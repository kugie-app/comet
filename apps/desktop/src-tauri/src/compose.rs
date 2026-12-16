//! Writing mail: Gmail drafts, staged attachments, and the outbox behind Send, Undo send and
//! Send later.
//!
//! Every send goes through the local outbox. "Send" schedules the message ten seconds out, which
//! is the undo window; "Send later" schedules it for the chosen time. The outbox runner sends what
//! is due while Comet is running, and on the next launch anything that came due while it was
//! closed, reported as sent late.

use base64::Engine;
use comet_gmail::mime::{Outgoing, OutgoingAttachment};
use comet_store::{Addr, OutboxItem, now_ms};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::State;
use tokio::sync::Notify;

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use crate::sync::Syncer;

/// How long Undo send stays open.
pub const UNDO_MS: i64 = 10_000;
/// Sent this long after its time, a message is reported as sent late.
const LATE_MS: i64 = 60_000;
const RETRY_MS: i64 = 60_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StagedFile {
    pub id: String,
    pub filename: String,
    pub mime: String,
    pub size: usize,
}

/// The composer's state, as the UI holds it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Draft {
    pub account: String,
    pub to: Vec<Addr>,
    pub cc: Vec<Addr>,
    pub bcc: Vec<Addr>,
    pub subject: String,
    /// What the user wrote.
    pub html: String,
    pub text: String,
    /// The quoted message under a reply or forward, hidden in the composer.
    pub quote_html: Option<String>,
    pub quote_text: Option<String>,
    pub thread_id: Option<String>,
    pub in_reply_to: Option<String>,
    pub references: Option<String>,
    pub draft_id: Option<String>,
    pub attachments: Vec<StagedFile>,
    /// Which composer this came from (new, reply, replyAll, forward), so Undo reopens the same one.
    pub mode: Option<String>,
}

/// Files added to open composers, held until the message is sent or discarded.
#[derive(Default)]
pub struct Staging {
    files: Mutex<HashMap<String, OutgoingAttachment>>,
    next: AtomicU64,
}

impl Staging {
    pub fn add(&self, filename: &str, mime: &str, data: Vec<u8>) -> StagedFile {
        let id = format!("f{}", self.next.fetch_add(1, Ordering::Relaxed));
        let size = data.len();
        let att = OutgoingAttachment { filename: filename.into(), mime: mime.into(), data };
        self.files.lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), att);
        StagedFile { id, filename: filename.into(), mime: mime.into(), size }
    }

    pub fn get(&self, id: &str) -> Option<OutgoingAttachment> {
        self.files.lock().unwrap_or_else(|e| e.into_inner()).get(id).cloned()
    }

    pub fn remove(&self, id: &str) {
        self.files.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
    }
}

pub fn mime_for(filename: &str) -> &'static str {
    match filename.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("pdf") => "application/pdf",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("heic") => "image/heic",
        Some("txt") => "text/plain",
        Some("csv") => "text/csv",
        Some("zip") => "application/zip",
        Some("doc") => "application/msword",
        Some("docx") => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        Some("xlsx") => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        Some("pptx") => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

/// The RFC 5322 bytes for a draft.
pub fn build_raw(state: &AppState, staging: &Staging, d: &Draft) -> CmdResult<Vec<u8>> {
    let name = state.store().own_name(&d.account)?.unwrap_or_default();
    let mut attachments = vec![];
    for f in &d.attachments {
        attachments.push(staging.get(&f.id).ok_or_else(|| {
            CmdError::invalid(format!("{} is no longer attached. Add it again.", f.filename))
        })?);
    }
    let out = Outgoing {
        from: Addr { name, email: d.account.clone() },
        to: d.to.clone(),
        cc: d.cc.clone(),
        bcc: d.bcc.clone(),
        subject: d.subject.clone(),
        html: match &d.quote_html {
            Some(q) => format!("{}<br>{q}", d.html),
            None => d.html.clone(),
        },
        text: match &d.quote_text {
            Some(q) => format!("{}\n\n{q}", d.text),
            None => d.text.clone(),
        },
        in_reply_to: d.in_reply_to.clone(),
        references: d.references.clone(),
        attachments,
    };
    Ok(comet_gmail::mime::build(&out)?)
}

/// "To Ayu Pratiwi: Contract draft for January"
pub fn summary(d: &Draft) -> String {
    let who = d.to.first().map(|a| if a.name.is_empty() { a.email.clone() } else { a.name.clone() }).unwrap_or_default();
    let more = if d.to.len() + d.cc.len() > 1 { format!(" and {} more", d.to.len() + d.cc.len() - 1) } else { String::new() };
    let subject = if d.subject.trim().is_empty() { "(no subject)" } else { d.subject.trim() };
    format!("To {who}{more}: {subject}")
}

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

/// Puts a draft in the outbox to go at `send_at`.
pub fn queue(state: &AppState, staging: &Staging, d: &Draft, send_at: i64) -> CmdResult<OutboxItem> {
    if d.to.is_empty() && d.cc.is_empty() && d.bcc.is_empty() {
        return Err(CmdError::invalid("Add someone to send this to."));
    }
    let raw = build_raw(state, staging, d)?;
    let item = OutboxItem {
        id: format!("o{}-{}", now_ms(), NEXT_ID.fetch_add(1, Ordering::Relaxed)),
        account_id: d.account.clone(),
        send_at,
        raw,
        thread_id: d.thread_id.clone(),
        draft_id: d.draft_id.clone(),
        summary: summary(d),
        state: "scheduled".into(),
        error: None,
        draft: Some(serde_json::to_string(d).map_err(|e| CmdError::invalid(e.to_string()))?),
    };
    state.store().add_outbox(&item)?;
    Ok(item)
}

/// Sends everything due. Runs on its own task; `poke` wakes it when something is queued.
pub struct Outbox {
    pub sync: Arc<Syncer>,
    wake: Notify,
}

impl Outbox {
    pub fn new(sync: Arc<Syncer>) -> Self {
        Outbox { sync, wake: Notify::new() }
    }

    pub fn poke(&self) {
        self.wake.notify_one();
    }

    pub async fn run(self: Arc<Self>) {
        loop {
            self.send_due(now_ms()).await;
            let next = self.sync.state.store().scheduled_outbox().ok().and_then(|v| v.first().map(|o| o.send_at));
            let wait = next.map(|t| (t - now_ms()).clamp(200, 30_000)).unwrap_or(30_000);
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_millis(wait as u64)) => {}
                _ = self.wake.notified() => {}
            }
        }
    }

    /// Sends every item due at `now`. Returns how many went out.
    pub async fn send_due(&self, now: i64) -> usize {
        let state = &self.sync.state;
        let due = state.store().due_outbox(now).unwrap_or_default();
        let mut sent = 0;
        for item in due {
            if !state.store().claim_outbox(&item.id).unwrap_or(false) {
                continue;
            }
            match state.gmail.send(&item.account_id, &item.raw, item.thread_id.as_deref()).await {
                Ok(_) => {
                    sent += 1;
                    let _ = state.store().set_outbox_state(&item.id, "sent", None);
                    if let Some(draft) = &item.draft_id {
                        let _ = state.gmail.delete_draft(&item.account_id, draft).await;
                    }
                    let late = now - item.send_at > LATE_MS;
                    (self.sync.emit)(
                        "outbox-sent",
                        json!({ "id": item.id, "summary": item.summary, "late": late, "sendAt": item.send_at }),
                    );
                    let sync = self.sync.clone();
                    let account = item.account_id.clone();
                    tokio::spawn(async move { sync.sync_account(&account).await });
                }
                Err(e) if e.is_transient() => {
                    let _ = state.store().reschedule_outbox(&item.id, now + RETRY_MS, Some(&e.to_string()));
                }
                Err(e) => {
                    let _ = state.store().set_outbox_state(&item.id, "failed", Some(&e.to_string()));
                    (self.sync.emit)(
                        "outbox-failed",
                        json!({ "id": item.id, "summary": item.summary, "error": e.to_string(), "draft": item.draft }),
                    );
                }
            }
        }
        sent
    }
}

// ---- commands ----------------------------------------------------------------------------------

#[tauri::command(async)]
pub fn contacts_search(state: State<'_, Arc<AppState>>, query: String) -> CmdResult<Vec<Addr>> {
    let found = state.store().contacts(&query, 20)?;
    Ok(found.into_iter().filter(|a| !crate::sort::is_robot(&a.email)).take(8).collect())
}

#[tauri::command(async)]
pub fn compose_attach(staging: State<'_, Arc<Staging>>, filename: String, mime: String, data: String) -> CmdResult<StagedFile> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| CmdError::invalid("Could not read that file"))?;
    let mime = if mime.is_empty() { mime_for(&filename).to_string() } else { mime };
    Ok(staging.add(&filename, &mime, bytes))
}

#[tauri::command(async)]
pub fn compose_attach_path(staging: State<'_, Arc<Staging>>, path: String) -> CmdResult<StagedFile> {
    let p = std::path::Path::new(&path);
    let bytes = std::fs::read(p).map_err(|e| CmdError::invalid(format!("Could not read {path}: {e}")))?;
    let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("attachment").to_string();
    Ok(staging.add(&name, mime_for(&name), bytes))
}

#[tauri::command(async)]
pub fn compose_detach(staging: State<'_, Arc<Staging>>, id: String) {
    staging.remove(&id);
}

/// Saves the draft to Gmail and returns its id.
#[tauri::command]
pub async fn draft_save(
    state: State<'_, Arc<AppState>>,
    staging: State<'_, Arc<Staging>>,
    draft: Draft,
) -> CmdResult<String> {
    let raw = build_raw(&state, &staging, &draft)?;
    let saved = state.gmail.save_draft(&draft.account, draft.draft_id.as_deref(), &raw, draft.thread_id.as_deref()).await?;
    Ok(saved.id)
}

#[tauri::command]
pub async fn draft_discard(state: State<'_, Arc<AppState>>, account: String, draft_id: String) -> CmdResult<()> {
    state.gmail.delete_draft(&account, &draft_id).await?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Queued {
    pub id: String,
    pub send_at: i64,
    pub summary: String,
}

/// Queues a message. Without `sendAt` it goes after the undo window.
#[tauri::command(async)]
pub fn send_queue(
    state: State<'_, Arc<AppState>>,
    staging: State<'_, Arc<Staging>>,
    outbox: State<'_, Arc<Outbox>>,
    draft: Draft,
    send_at: Option<i64>,
) -> CmdResult<Queued> {
    let at = send_at.unwrap_or_else(|| now_ms() + UNDO_MS);
    let item = queue(&state, &staging, &draft, at)?;
    outbox.poke();
    Ok(Queued { id: item.id, send_at: item.send_at, summary: item.summary })
}

/// Takes a queued message back. Returns its draft, or nothing when it has already gone.
#[tauri::command(async)]
pub fn send_cancel(state: State<'_, Arc<AppState>>, id: String) -> CmdResult<Option<Draft>> {
    let store = state.store();
    if !store.cancel_outbox(&id)? {
        return Ok(None);
    }
    let draft = store.outbox_item(&id)?.and_then(|o| o.draft).and_then(|j| serde_json::from_str(&j).ok());
    Ok(draft)
}

#[tauri::command(async)]
pub fn outbox_list(state: State<'_, Arc<AppState>>) -> CmdResult<Vec<Queued>> {
    Ok(state
        .store()
        .scheduled_outbox()?
        .into_iter()
        .map(|o| Queued { id: o.id, send_at: o.send_at, summary: o.summary })
        .collect())
}

#[tauri::command(async)]
pub fn setting_get(state: State<'_, Arc<AppState>>, key: String) -> CmdResult<Option<String>> {
    Ok(state.store().setting(&key)?)
}

#[tauri::command(async)]
pub fn setting_set(state: State<'_, Arc<AppState>>, key: String, value: String) -> CmdResult<()> {
    Ok(state.store().set_setting(&key, &value)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summaries_name_the_first_recipient() {
        let d = Draft {
            to: vec![Addr { name: "Ayu Pratiwi".into(), email: "ayu@x".into() }],
            cc: vec![Addr { name: String::new(), email: "bima@x".into() }],
            subject: "Contract".into(),
            ..Default::default()
        };
        assert_eq!(summary(&d), "To Ayu Pratiwi and 1 more: Contract");
        assert_eq!(summary(&Draft { to: vec![Addr { name: String::new(), email: "a@x".into() }], ..Default::default() }), "To a@x: (no subject)");
    }

    #[test]
    fn file_types_are_guessed_from_names() {
        assert_eq!(mime_for("Contract.PDF"), "application/pdf");
        assert_eq!(mime_for("notes"), "application/octet-stream");
    }
}
