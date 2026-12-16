//! Search: the local cache first (FTS5, instant, offline), then Gmail's own search for anything
//! older than the cache, whose results are fetched into the cache.

use comet_store::Thread;
use std::collections::BTreeSet;
use std::sync::Arc;
use tauri::State;

use crate::error::CmdResult;
use crate::state::AppState;
use crate::sync::Syncer;

const LIMIT: usize = 50;

/// Splits `from:ayu contract` into sender filters and free text.
pub fn parse(query: &str) -> (Vec<String>, String) {
    let mut from = vec![];
    let mut text = vec![];
    for t in query.split_whitespace() {
        match t.strip_prefix("from:") {
            Some(f) if !f.is_empty() => from.push(f.trim_matches('"').to_lowercase()),
            _ => text.push(t),
        }
    }
    (from, text.join(" "))
}

pub fn local(state: &AppState, query: &str) -> CmdResult<Vec<Thread>> {
    let (from, text) = parse(query);
    let store = state.store();
    let mut keys: Vec<(String, String)> = vec![];
    if !text.is_empty() {
        for h in store.search(&text, LIMIT * 2)? {
            let k = (h.account_id, h.thread_id);
            if !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    for f in &from {
        let by_sender: BTreeSet<(String, String)> = store.threads_by_sender_like(f, LIMIT * 4)?.into_iter().collect();
        if text.is_empty() && keys.is_empty() {
            keys = store.threads_by_sender_like(f, LIMIT)?;
        } else {
            keys.retain(|k| by_sender.contains(k));
        }
    }
    let mut out = vec![];
    for (a, t) in keys.into_iter().take(LIMIT) {
        if let Some(th) = store.thread(&a, &t)? {
            out.push(th);
        }
    }
    Ok(out)
}

/// Asks Gmail, fetches the messages the cache lacks, and returns the matching threads.
pub async fn remote(sync: &Syncer, query: &str) -> CmdResult<Vec<Thread>> {
    let state = &sync.state;
    let accounts = state.store().accounts()?;
    let mut keys: Vec<(String, String)> = vec![];
    for a in accounts {
        let (refs, _) = match state.gmail.list_messages(&a.id, query, None, 25).await {
            Ok(r) => r,
            Err(e) if e.is_transient() => continue,
            Err(e) => return Err(e.into()),
        };
        let missing: Vec<String> = {
            let store = state.store();
            refs.iter().filter(|r| !store.has_message(&a.id, &r.id).unwrap_or(false)).map(|r| r.id.clone()).collect()
        };
        if !missing.is_empty() {
            let fetched = sync.fetch_messages(&a.id, missing).await?;
            crate::sort::classify(state, &fetched.into_iter().collect());
        }
        for r in refs {
            let k = (a.id.clone(), r.thread_id.clone());
            if !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    let store = state.store();
    let mut out: Vec<Thread> = keys.into_iter().filter_map(|(a, t)| store.thread(&a, &t).ok().flatten()).collect();
    out.sort_by(|a, b| b.last_date.cmp(&a.last_date));
    Ok(out)
}

#[tauri::command(async)]
pub fn search_local(state: State<'_, Arc<AppState>>, query: String) -> CmdResult<Vec<Thread>> {
    local(&state, &query)
}

#[tauri::command]
pub async fn search_gmail(sync: State<'_, Arc<Syncer>>, query: String) -> CmdResult<Vec<Thread>> {
    remote(&sync, &query).await
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn from_filters_are_split_from_text() {
        assert_eq!(parse("from:Ayu contract draft"), (vec!["ayu".to_string()], "contract draft".to_string()));
        assert_eq!(parse("from: lunch"), (vec![], "from: lunch".to_string()));
    }
}
