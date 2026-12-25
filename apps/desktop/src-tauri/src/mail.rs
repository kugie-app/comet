//! Reading and acting on mail from the UI.

use comet_store::{Message, Thread, View};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use crate::sync::{Syncer, ThreadOp};

#[tauri::command(async)]
pub fn threads_list(state: State<'_, Arc<AppState>>, view: View, account: Option<String>) -> CmdResult<Vec<Thread>> {
    Ok(state.store().threads(view, account.as_deref())?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadDetail {
    pub thread: Thread,
    pub messages: Vec<Message>,
}

#[tauri::command(async)]
pub fn thread_get(state: State<'_, Arc<AppState>>, account: String, id: String) -> CmdResult<ThreadDetail> {
    let store = state.store();
    let thread = store.thread(&account, &id)?.ok_or_else(|| CmdError::invalid("This conversation is gone"))?;
    let messages = store.thread_messages(&account, &id)?.into_iter().filter(|m| !m.has("DRAFT")).collect();
    Ok(ThreadDetail { thread, messages })
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Archive,
    Unarchive,
    Star,
    Unstar,
    Trash,
    Untrash,
    MarkRead,
    MarkUnread,
}

impl Action {
    pub fn op(self) -> ThreadOp {
        let l = |add: &[&str], remove: &[&str]| ThreadOp::Labels {
            add: add.iter().map(|s| s.to_string()).collect(),
            remove: remove.iter().map(|s| s.to_string()).collect(),
        };
        match self {
            // Archiving also marks read, as Superhuman and Gmail's "done" do.
            Action::Archive => l(&[], &["INBOX", "UNREAD"]),
            Action::Unarchive => ThreadOp::unarchive(),
            Action::Star => l(&["STARRED"], &[]),
            Action::Unstar => l(&[], &["STARRED"]),
            Action::Trash => ThreadOp::Trash,
            Action::Untrash => ThreadOp::Untrash,
            Action::MarkRead => l(&[], &["UNREAD"]),
            Action::MarkUnread => l(&["UNREAD"], &[]),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadRef {
    pub account: String,
    pub id: String,
}

/// Applies an action to one or many threads, possibly across accounts (a stack spans them).
#[tauri::command]
pub async fn threads_act(sync: State<'_, Arc<Syncer>>, threads: Vec<ThreadRef>, action: Action) -> CmdResult<()> {
    let mut by_account: std::collections::BTreeMap<String, Vec<String>> = Default::default();
    for t in threads {
        by_account.entry(t.account).or_default().push(t.id);
    }
    for (account, ids) in by_account {
        sync.apply(&account, &ids, action.op()).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn sync_now(sync: State<'_, Arc<Syncer>>, wait: Option<bool>) -> CmdResult<()> {
    let sync = sync.inner().clone();
    if wait.unwrap_or(false) {
        // The sync button spins until the mail is in; AI sorting carries on in the background.
        if sync.sync_accounts().await {
            tauri::async_runtime::spawn(async move { crate::ai::after_sync(&sync).await });
        }
    } else {
        tauri::async_runtime::spawn(async move { sync.sync_all().await });
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub messages: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxAddress {
    pub email: String,
    pub name: String,
    pub threads: i64,
}

/// Every address mail came in on (Google Groups, aliases, plus-addresses), most used first.
#[tauri::command(async)]
pub fn addresses_list(state: State<'_, Arc<AppState>>) -> CmdResult<Vec<InboxAddress>> {
    Ok(state
        .store()
        .inbox_addresses()?
        .into_iter()
        .map(|(a, threads)| InboxAddress { email: a.email, name: a.name, threads })
        .collect())
}

#[tauri::command(async)]
pub fn cache_stats(state: State<'_, Arc<AppState>>) -> CmdResult<CacheStats> {
    Ok(CacheStats { messages: state.store().message_count()? })
}

/// Moves every message from a sender to a stack, back to conversations, or mutes them.
#[tauri::command(async)]
pub fn sender_move(app: tauri::AppHandle, state: State<'_, Arc<AppState>>, email: String, kind: String) -> CmdResult<usize> {
    use tauri::Emitter;
    if !crate::sort::KINDS.contains(&kind.as_str()) && kind != crate::sort::MUTED {
        return Err(CmdError::invalid("Unknown stack"));
    }
    let n = crate::sort::move_sender(&state, &email, &kind)?;
    let _ = app.emit("mail-changed", ());
    Ok(n)
}

/// Unsubscribes from the sender of a message and archives their mail in the inbox.
#[tauri::command]
pub async fn sender_unsubscribe(
    state: State<'_, Arc<AppState>>,
    sync: State<'_, Arc<Syncer>>,
    account: String,
    message_id: String,
) -> CmdResult<crate::unsubscribe::Unsubscribed> {
    let m = state.store().message(&account, &message_id)?.ok_or_else(|| CmdError::invalid("Message not found"))?;
    let result = crate::unsubscribe::unsubscribe(&state, &m).await?;
    if !matches!(result, crate::unsubscribe::Unsubscribed::Unavailable) {
        let threads: Vec<(String, String)> = state.store().threads_from_sender(&m.from.email)?;
        let mut by_account: std::collections::BTreeMap<String, Vec<String>> = Default::default();
        for (a, t) in threads {
            by_account.entry(a).or_default().push(t);
        }
        for (a, ids) in by_account {
            sync.apply(&a, &ids, Action::Archive.op()).await?;
        }
    }
    Ok(result)
}
