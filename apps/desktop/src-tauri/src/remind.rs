//! Remind me: a conversation leaves the inbox now and comes back at a set time. Gmail's API has
//! no snooze, so the reminder lives in the local store and this Mac brings the thread back,
//! while Comet runs or at its next launch.

use comet_store::{Snooze, now_ms};
use serde::Serialize;
use serde_json::json;
use std::sync::Arc;
use std::time::Duration;
use tauri::State;

use crate::error::CmdResult;
use crate::mail::Action;
use crate::sync::{Syncer, ThreadOp};

/// Brings back every thread due at `now`. Returns how many came back.
pub async fn return_due(sync: &Arc<Syncer>, now: i64) -> usize {
    let due = sync.state.store().due_snoozes(now).unwrap_or_default();
    let mut back = 0;
    for s in &due {
        let op = ThreadOp::Labels { add: vec!["INBOX".into(), "UNREAD".into()], remove: vec![] };
        if sync.apply(&s.account_id, std::slice::from_ref(&s.thread_id), op).await.is_ok() {
            let _ = sync.state.store().remove_snooze(&s.account_id, &s.thread_id);
            back += 1;
        }
    }
    if back > 0 {
        let late = due.iter().any(|s| now - s.until > 60_000);
        (sync.emit)("reminders-returned", json!({ "count": back, "late": late }));
    }
    back
}

pub async fn run(sync: Arc<Syncer>) {
    loop {
        return_due(&sync, now_ms()).await;
        tokio::time::sleep(Duration::from_secs(30)).await;
    }
}

#[tauri::command]
pub async fn thread_remind(sync: State<'_, Arc<Syncer>>, account: String, id: String, until: i64) -> CmdResult<()> {
    sync.state.store().add_snooze(&Snooze { account_id: account.clone(), thread_id: id.clone(), until })?;
    sync.apply(&account, &[id], Action::Archive.op()).await?;
    Ok(())
}

/// Cancels a reminder and puts the thread back in the inbox now.
#[tauri::command]
pub async fn thread_remind_cancel(sync: State<'_, Arc<Syncer>>, account: String, id: String) -> CmdResult<()> {
    sync.state.store().remove_snooze(&account, &id)?;
    sync.apply(&account, &[id], ThreadOp::unarchive()).await?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub account: String,
    pub id: String,
    pub until: i64,
    pub subject: String,
}

#[tauri::command(async)]
pub fn reminders_list(sync: State<'_, Arc<Syncer>>) -> CmdResult<Vec<Reminder>> {
    let store = sync.state.store();
    Ok(store
        .snoozes()?
        .into_iter()
        .map(|s| {
            let subject = store.thread(&s.account_id, &s.thread_id).ok().flatten().map(|t| t.subject).unwrap_or_default();
            Reminder { account: s.account_id, id: s.thread_id, until: s.until, subject }
        })
        .collect())
}
