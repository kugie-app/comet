//! Reading and acting on mail from the UI.

use comet_store::{Message, Thread, View};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use crate::sync::{Syncer, ThreadOp};

#[tauri::command]
pub fn threads_list(state: State<'_, Arc<AppState>>, view: View, account: Option<String>) -> CmdResult<Vec<Thread>> {
    Ok(state.store().threads(view, account.as_deref())?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadDetail {
    pub thread: Thread,
    pub messages: Vec<Message>,
}

#[tauri::command]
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
pub async fn sync_now(sync: State<'_, Arc<Syncer>>) -> CmdResult<()> {
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn(async move { sync.sync_all().await });
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub messages: i64,
}

#[tauri::command]
pub fn cache_stats(state: State<'_, Arc<AppState>>) -> CmdResult<CacheStats> {
    Ok(CacheStats { messages: state.store().message_count()? })
}
