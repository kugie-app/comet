//! Gmail sync: a first full sync to the agreed depth, then incremental sync from Gmail's
//! history API. Local actions apply to the cache first and reach Gmail through `pending_ops`,
//! so they survive being offline.

use comet_gmail::api::MessageRef;
use comet_gmail::{Error, mime};
use comet_store::Account;
#[cfg(test)]
use comet_store::Message;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use tokio::sync::{Mutex, Semaphore, watch};

use crate::state::AppState;

/// What the first sync fetches: everything in Inbox and Starred, plus 90 days of the rest.
pub const INITIAL_QUERIES: &[&str] = &["in:inbox", "is:starred", "newer_than:90d -in:inbox"];
const FETCH_CONCURRENCY: usize = 8;
const BATCH_EMIT: usize = 25;
/// How often the account's aliases (Gmail's send-as list) are read again.
const ALIASES_EVERY_MS: i64 = 24 * 60 * 60 * 1000;
/// Bumped when parsing learns to keep something new, so mail still in view is read once more.
const REPARSE_VERSION: &str = "1";
/// Messages read again between saves of the re-read's progress.
const REPARSE_CHUNK: usize = 200;

fn aliases_key(account: &str) -> String {
    format!("aliases.{account}")
}
fn reparse_key(account: &str) -> String {
    format!("reparsed.{account}")
}
/// "{version}:{message id}": the last message an unfinished re-read got through.
fn reparse_from_key(account: &str) -> String {
    format!("reparse_from.{account}")
}

pub type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncProgress {
    pub account_id: String,
    pub done: usize,
    pub total: usize,
}

/// One sync at a time per account.
#[derive(Default)]
pub struct SyncLocks(Mutex<HashMap<String, Arc<Mutex<()>>>>);

impl SyncLocks {
    async fn get(&self, account: &str) -> Arc<Mutex<()>> {
        self.0.lock().await.entry(account.to_string()).or_default().clone()
    }
}

/// Changes to apply to a thread, both locally and in Gmail.
#[derive(Debug, Clone, PartialEq)]
pub enum ThreadOp {
    Labels { add: Vec<String>, remove: Vec<String> },
    Trash,
    Untrash,
}

impl ThreadOp {
    pub fn to_json(&self) -> Value {
        match self {
            ThreadOp::Labels { add, remove } => json!({ "add": add, "remove": remove }),
            ThreadOp::Trash => json!({ "trash": true }),
            ThreadOp::Untrash => json!({ "untrash": true }),
        }
    }
    pub fn from_json(v: &Value) -> Option<Self> {
        if v["trash"] == json!(true) {
            return Some(ThreadOp::Trash);
        }
        if v["untrash"] == json!(true) {
            return Some(ThreadOp::Untrash);
        }
        let list = |k: &str| -> Vec<String> {
            v[k].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
        };
        Some(ThreadOp::Labels { add: list("add"), remove: list("remove") })
    }
    pub fn unarchive() -> Self {
        ThreadOp::Labels { add: vec!["INBOX".into()], remove: vec![] }
    }
}

pub struct Syncer {
    pub state: Arc<AppState>,
    pub emit: Emit,
    locks: SyncLocks,
    /// One replay of queued actions at a time per account, so no action reaches Gmail twice.
    replays: SyncLocks,
    /// The pass over every account now running, if any. Its sender drops when the pass ends,
    /// which is what requests that joined it wait for.
    pass: std::sync::Mutex<Option<watch::Receiver<()>>>,
}

impl Syncer {
    pub fn new(state: Arc<AppState>, emit: Emit) -> Self {
        Syncer { state, emit, locks: SyncLocks::default(), replays: SyncLocks::default(), pass: Default::default() }
    }

    fn changed(&self) {
        (self.emit)("mail-changed", Value::Null);
    }

    /// Fetches and stores messages by id, emitting progress as it goes.
    pub(crate) async fn fetch_messages(&self, account: &str, ids: Vec<String>) -> Result<Vec<(String, String)>, Error> {
        let total = ids.len();
        let aliases: Arc<Vec<String>> = Arc::new(self.aliases(account));
        let sem = Arc::new(Semaphore::new(FETCH_CONCURRENCY));
        let mut tasks = tokio::task::JoinSet::new();
        for id in ids {
            let gmail = self.state.gmail.clone();
            let account = account.to_string();
            let sem = sem.clone();
            let aliases = aliases.clone();
            tasks.spawn(async move {
                let _permit = sem.acquire().await;
                let raw = gmail.get_raw(&account, &id).await;
                (id, raw.and_then(|r| mime::parse(&account, &aliases, &r)))
            });
        }
        let mut done = 0;
        let mut touched = vec![];
        // Threads stored since the last progress emit: only these are sorted, so each batch costs
        // the same however long the sync (sorting the whole list each time grew as n²).
        let mut batch: Vec<(String, String)> = vec![];
        let mut first_error = None;
        while let Some(res) = tasks.join_next().await {
            let (_, parsed) = res.map_err(|e| Error::Other(e.to_string()))?;
            done += 1;
            match parsed {
                Ok(m) => {
                    touched.push((m.account_id.clone(), m.thread_id.clone()));
                    batch.push((m.account_id.clone(), m.thread_id.clone()));
                    self.state.store().upsert_message(&m)?;
                }
                // A message deleted between list and get: skip it.
                Err(Error::Api { status: 404, .. }) => {}
                Err(e) if e.is_transient() || matches!(e, Error::Revoked | Error::NotConnected) => {
                    first_error.get_or_insert(e);
                }
                Err(e) => log::warn!("message_skipped error={e}"),
            }
            if done % BATCH_EMIT == 0 || done == total {
                (self.emit)(
                    "sync-progress",
                    serde_json::to_value(SyncProgress { account_id: account.into(), done, total }).unwrap(),
                );
                self.after_store(&batch);
                batch.clear();
                self.changed();
            }
        }
        if let Some(e) = first_error {
            return Err(e);
        }
        Ok(touched)
    }

    /// The account's aliases as last read from Gmail.
    fn aliases(&self, account: &str) -> Vec<String> {
        let raw = self.state.store().setting(&aliases_key(account)).ok().flatten();
        raw.and_then(|r| serde_json::from_str::<(i64, Vec<String>)>(&r).ok()).map(|(_, a)| a).unwrap_or_default()
    }

    /// Reads the account's aliases from Gmail when they're a day old. Failing is fine: mail to an
    /// alias then simply shows no address chip until the next try.
    async fn refresh_aliases(&self, account: &str) {
        let key = aliases_key(account);
        let at = self.state.store().setting(&key).ok().flatten()
            .and_then(|r| serde_json::from_str::<(i64, Vec<String>)>(&r).ok())
            .map(|(at, _)| at)
            .unwrap_or(0);
        let now = comet_store::now_ms();
        if now - at < ALIASES_EVERY_MS {
            return;
        }
        match self.state.gmail.send_as(account).await {
            Ok(list) => {
                let _ = self.state.store().set_setting(&key, &serde_json::to_string(&(now, list)).unwrap_or_default());
            }
            Err(e) => log::warn!("aliases_failed error={e}"),
        }
    }

    /// Reads mail still in view (inbox and starred) once more after an update that keeps more
    /// from each message, so it gets the new details without a full resync.
    pub(crate) async fn reparse_visible(&self, account: &str) {
        let key = reparse_key(account);
        if self.state.store().setting(&key).ok().flatten().as_deref() == Some(REPARSE_VERSION) {
            return;
        }
        // Where an earlier try stopped, if it was reading for this same version.
        let from_key = reparse_from_key(account);
        let saved = self.state.store().setting(&from_key).ok().flatten();
        let after = saved
            .as_deref()
            .and_then(|s| s.split_once(':'))
            .filter(|(v, _)| *v == REPARSE_VERSION)
            .map(|(_, id)| id.to_string());
        let ids = match self.state.store().visible_message_ids(account, after.as_deref()) {
            Ok(ids) => ids,
            Err(_) => return,
        };
        log::info!("reparse_started messages={} resumed={}", ids.len(), after.is_some());
        // In chunks, saving progress after each: a failure then costs one chunk, not the lot.
        for chunk in ids.chunks(REPARSE_CHUNK) {
            if let Err(e) = self.fetch_messages(account, chunk.to_vec()).await {
                log::warn!("reparse_failed error={e}");
                return;
            }
            let last = chunk.last().expect("chunks are never empty");
            let _ = self.state.store().set_setting(&from_key, &format!("{REPARSE_VERSION}:{last}"));
        }
        let store = self.state.store();
        let _ = store.set_setting(&key, REPARSE_VERSION);
        let _ = store.set_setting(&from_key, "");
    }

    /// Hook for work that follows new mail: sorting into stacks, notifications.
    fn after_store(&self, touched: &[(String, String)]) {
        let threads: BTreeSet<(String, String)> = touched.iter().cloned().collect();
        crate::sort::classify(&self.state, &threads);
    }

    /// The first sync: lists every message in scope and fetches the ones not cached yet.
    pub async fn full_sync(&self, account: &str) -> Result<(), Error> {
        let lock = self.locks.get(account).await;
        let _guard = lock.lock().await;
        self.state.store().set_sync_state(account, "initial", None)?;
        (self.emit)("accounts-changed", Value::Null);
        let profile = self.state.gmail.profile(account).await?;
        self.refresh_aliases(account).await;
        let cached = self.state.store().message_ids(account)?;
        let mut wanted: Vec<String> = vec![];
        let mut seen: HashSet<String> = HashSet::new();
        for q in INITIAL_QUERIES {
            let mut page: Option<String> = None;
            loop {
                let (refs, next) = self.state.gmail.list_messages(account, q, page.as_deref(), 500).await?;
                for MessageRef { id, .. } in refs {
                    if seen.insert(id.clone()) && !cached.contains(&id) {
                        wanted.push(id);
                    }
                }
                match next {
                    Some(n) => page = Some(n),
                    None => break,
                }
            }
        }
        self.fetch_messages(account, wanted).await?;
        let store = self.state.store();
        // Everything just fetched was parsed with today's rules.
        store.set_setting(&reparse_key(account), REPARSE_VERSION)?;
        store.set_history_id(account, &profile.history_id)?;
        store.set_sync_state(account, "ready", None)?;
        drop(store);
        (self.emit)("accounts-changed", Value::Null);
        Ok(())
    }

    /// Applies Gmail's changes since the stored cursor. Falls back to a full sync when Gmail
    /// no longer has history that old.
    pub async fn incremental_sync(&self, account: &str) -> Result<(), Error> {
        let Some(start) = self.state.store().account(account)?.and_then(|a| a.history_id) else {
            return self.full_sync(account).await;
        };
        self.replay_pending(account).await;
        let lock = self.locks.get(account).await;
        let guard = lock.lock().await;
        let mut page: Option<String> = None;
        let mut added: Vec<String> = vec![];
        let mut relabeled: BTreeSet<String> = BTreeSet::new();
        let mut deleted: Vec<String> = vec![];
        let latest;
        loop {
            let h = match self.state.gmail.history(account, &start, page.as_deref()).await {
                Err(Error::HistoryExpired) => {
                    drop(guard);
                    return self.full_sync(account).await;
                }
                other => other?,
            };
            for rec in h.history {
                added.extend(rec.messages_added.into_iter().map(|m| m.message.id));
                deleted.extend(rec.messages_deleted.into_iter().map(|m| m.message.id));
                for m in rec.labels_added.into_iter().chain(rec.labels_removed) {
                    relabeled.insert(m.message.id);
                }
            }
            match h.next_page_token {
                Some(n) => page = Some(n),
                None => {
                    latest = h.history_id;
                    break;
                }
            }
        }
        let deleted_set: HashSet<&String> = deleted.iter().collect();
        let mut new_ids = vec![];
        {
            let store = self.state.store();
            for id in &added {
                if !deleted_set.contains(id) && !store.has_message(account, id)? && !new_ids.contains(id) {
                    new_ids.push(id.clone());
                }
            }
        }
        let mut touched = self.fetch_messages(account, new_ids.clone()).await?;
        for id in relabeled.iter().filter(|id| !new_ids.contains(id) && !deleted_set.contains(id)) {
            if !self.state.store().has_message(account, id)? {
                continue;
            }
            match self.state.gmail.get_labels(account, id).await {
                Ok(r) => {
                    self.state.store().set_labels(account, id, &r.label_ids)?;
                    touched.push((account.to_string(), r.thread_id));
                }
                Err(Error::Api { status: 404, .. }) => self.state.store().delete_message(account, id)?,
                Err(e) => return Err(e),
            }
        }
        for id in &deleted {
            self.state.store().delete_message(account, id)?;
        }
        let store = self.state.store();
        store.set_history_id(account, &latest)?;
        store.set_sync_state(account, "ready", None)?;
        drop(store);
        if !touched.is_empty() || !deleted.is_empty() {
            self.after_store(&touched);
            self.changed();
        }
        // Only incremental sync notifies: a first sync of years of mail must stay quiet.
        let fresh = {
            let store = self.state.store();
            if crate::desktop::notifications_on(&store) { crate::desktop::people_mail(&store, account, &new_ids) } else { vec![] }
        };
        if !fresh.is_empty() {
            (self.emit)("people-mail", serde_json::to_value(&fresh).unwrap_or_default());
        }
        Ok(())
    }

    /// Syncs one account, recording the error on the account instead of failing loudly.
    pub async fn sync_account(&self, account: &str) {
        let started = std::time::Instant::now();
        let result = self.incremental_sync(account).await;
        if result.is_ok() {
            self.refresh_aliases(account).await;
            self.reparse_visible(account).await;
        }
        let ms = started.elapsed().as_millis();
        if ms > 30_000 {
            log::warn!("sync_slow ms={ms} ok={}", result.is_ok());
        }
        if let Err(e) = result {
            log::warn!("sync_failed transient={} error={e}", e.is_transient());
            let state = if e.is_transient() { "ready" } else { "error" };
            let _ = self.state.store().set_sync_state(account, state, Some(&e.to_string()));
            (self.emit)("accounts-changed", Value::Null);
        }
    }

    pub async fn sync_all(&self) {
        if self.sync_accounts().await {
            crate::ai::after_sync(self).await;
        }
    }

    /// Syncs every account in turn, without the AI sorting that follows. When a pass is already
    /// running (the timer, window focus and the sync button all ask), waits for that one instead
    /// of queueing another behind it. Returns whether this call did the syncing.
    pub async fn sync_accounts(&self) -> bool {
        let (running, _done) = {
            let mut pass = self.pass.lock().unwrap_or_else(|e| e.into_inner());
            // An error means the sender is gone: that pass has ended.
            match pass.as_ref().filter(|p| p.has_changed().is_ok()) {
                Some(p) => (Some(p.clone()), None),
                None => {
                    let (tx, rx) = watch::channel(());
                    *pass = Some(rx);
                    (None, Some(tx))
                }
            }
        };
        if let Some(mut running) = running {
            let _ = running.changed().await;
            return false;
        }
        let accounts: Vec<Account> = self.state.store().accounts().unwrap_or_default();
        for a in accounts {
            self.sync_account(&a.id).await;
        }
        true
    }

    /// Applies an action to the cache now and queues it for Gmail. Returns as soon as the cache
    /// has it: the queue reaches Gmail in the background, so a slow network never holds up the UI.
    pub async fn apply(self: &Arc<Self>, account: &str, thread_ids: &[String], op: ThreadOp) -> Result<(), Error> {
        {
            let store = self.state.store();
            for t in thread_ids {
                match &op {
                    ThreadOp::Labels { add, remove } => {
                        let add: Vec<&str> = add.iter().map(String::as_str).collect();
                        let remove: Vec<&str> = remove.iter().map(String::as_str).collect();
                        store.modify_thread_labels(account, t, &add, &remove)?;
                    }
                    ThreadOp::Trash => {
                        store.modify_thread_labels(account, t, &["TRASH"], &["INBOX"])?;
                    }
                    ThreadOp::Untrash => {
                        store.modify_thread_labels(account, t, &["INBOX"], &["TRASH"])?;
                    }
                }
                store.add_pending_op(account, t, &op.to_json())?;
            }
        }
        self.changed();
        let this = self.clone();
        let account = account.to_string();
        tokio::spawn(async move { this.replay_pending(&account).await });
        Ok(())
    }

    /// Sends queued actions to Gmail in order. Stops at the first network failure so order holds.
    /// Waits for a replay already running on this account, then sends whatever it left.
    pub async fn replay_pending(&self, account: &str) {
        let lock = self.replays.get(account).await;
        let _one_at_a_time = lock.lock().await;
        let ops = match self.state.store().pending_ops(account) {
            Ok(o) => o,
            Err(_) => return,
        };
        for p in ops {
            let Some(op) = ThreadOp::from_json(&p.op) else {
                let _ = self.state.store().finish_pending_op(p.id);
                continue;
            };
            let res = match &op {
                ThreadOp::Labels { add, remove } => {
                    let add: Vec<&str> = add.iter().map(String::as_str).collect();
                    let remove: Vec<&str> = remove.iter().map(String::as_str).collect();
                    self.state.gmail.modify_thread(account, &p.thread_id, &add, &remove).await
                }
                ThreadOp::Trash => self.state.gmail.trash_thread(account, &p.thread_id).await,
                ThreadOp::Untrash => self.state.gmail.untrash_thread(account, &p.thread_id).await,
            };
            match res {
                Ok(()) | Err(Error::Api { status: 404, .. }) => {
                    let _ = self.state.store().finish_pending_op(p.id);
                }
                Err(e) if e.is_transient() => return,
                Err(e) => {
                    // Permanent failures are retried a few times, then dropped; the next sync
                    // brings the cache back in line with Gmail.
                    log::warn!("pending_op_failed attempts={} error={e}", p.attempts);
                    let store = self.state.store();
                    if p.attempts >= 3 {
                        let _ = store.finish_pending_op(p.id);
                    } else {
                        let _ = store.bump_pending_op(p.id);
                    }
                    if matches!(e, Error::Revoked | Error::NotConnected | Error::NoClient) {
                        return;
                    }
                }
            }
        }
    }
}

/// Builds a minimal stored message for tests and fixtures.
#[cfg(test)]
pub fn sample_message(account: &str, id: &str, thread: &str, labels: &[&str]) -> Message {
    Message {
        account_id: account.into(),
        id: id.into(),
        thread_id: thread.into(),
        internal_date: 1,
        labels: labels.iter().map(|s| s.to_string()).collect(),
        ..Default::default()
    }
}
