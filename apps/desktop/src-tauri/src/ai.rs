//! AI in Comet: off until a key is added. Sorts the conversations the rules were unsure about,
//! drafts and rewrites in the composer, and summarises long threads. Every call is logged to
//! `ai_usage` for the usage screen. The key lives in the Keychain and never reaches JS.

use chrono::{Duration as Days, Local, NaiveDate, TimeZone};
use comet_ai::prompts::{self, SortItem, ThreadMessage};
use comet_ai::{Client, Completion, Options, Prices, Provider, ProviderKind};
use comet_store::{AiUsage, Message, Thread, now_ms};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use tauri::State;

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use crate::sync::Syncer;

/// Keychain entry for the provider key.
pub const KEY: &str = "ai.key";
/// Threads sent per sorting request.
const SORT_BATCH: usize = 25;
/// Threads with this many messages get a summary.
pub const SUMMARY_MIN_MESSAGES: i64 = 6;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub enabled: bool,
    pub provider: ProviderKind,
    pub base_url: String,
    /// Sorts mail. A decisions model by default.
    pub model: String,
    /// Writes and summarises.
    pub chat_model: String,
    pub sorting: bool,
    pub write: bool,
    pub summaries: bool,
    /// "sk-or-v1-••••3f9a" when a key is stored.
    pub key_hint: Option<String>,
    /// Why the provider last refused a call, cleared by the next one that works.
    pub key_error: Option<String>,
    pub prices: Prices,
}

fn flag(state: &AppState, key: &str, default: bool) -> bool {
    match state.store().setting(key).ok().flatten().as_deref() {
        Some("true") => true,
        Some("false") => false,
        _ => default,
    }
}

fn text(state: &AppState, key: &str) -> Option<String> {
    state
        .store()
        .setting(key)
        .ok()
        .flatten()
        .filter(|s| !s.is_empty())
}

pub fn settings(state: &AppState) -> AiSettings {
    let provider = match text(state, "ai.provider").as_deref() {
        Some("custom") => ProviderKind::Custom,
        _ => ProviderKind::OpenRouter,
    };
    let num = |k: &str, d: f64| text(state, k).and_then(|s| s.parse().ok()).unwrap_or(d);
    let defaults = Prices::default();
    AiSettings {
        enabled: flag(state, "ai.enabled", false),
        provider,
        base_url: match provider {
            ProviderKind::OpenRouter => comet_ai::OPENROUTER_BASE.into(),
            ProviderKind::Custom => text(state, "ai.base_url").unwrap_or_default(),
        },
        model: text(state, "ai.model").unwrap_or_else(|| comet_ai::DEFAULT_MODEL.into()),
        chat_model: text(state, "ai.chat_model")
            .unwrap_or_else(|| comet_ai::DEFAULT_CHAT_MODEL.into()),
        sorting: flag(state, "ai.sorting", true),
        write: flag(state, "ai.write", true),
        summaries: flag(state, "ai.summaries", false),
        key_hint: text(state, "ai.key_hint"),
        key_error: text(state, "ai.key_error"),
        prices: Prices {
            input_per_m: num("ai.price_in", defaults.input_per_m),
            output_per_m: num("ai.price_out", defaults.output_per_m),
        },
    }
}

/// "sk-or-v1-••••3f9a": enough to recognise a key, never enough to use it.
pub fn key_hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() <= 12 {
        return "••••".into();
    }
    let head: String = chars[..8].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}

/// Who answers a call: the provider, its key and one of the two models.
struct Ai {
    http: reqwest::Client,
    key: String,
    s: AiSettings,
}

impl Ai {
    fn client(&self, model: &str) -> Client {
        Client::new(
            self.http.clone(),
            Provider {
                kind: self.s.provider,
                base_url: self.s.base_url.clone(),
                model: model.to_string(),
                api_key: self.key.clone(),
            },
        )
    }

    fn writer(&self) -> Client {
        self.client(&self.s.chat_model)
    }

    /// Sorts one batch: through the decisions endpoint for a decisions model, else by chat.
    async fn sort(
        &self,
        items: &[SortItem],
    ) -> comet_ai::Result<(HashMap<String, String>, Completion)> {
        let c = self.client(&self.s.model);
        let decide = || async {
            let (state, questions) = prompts::sort_decision(items);
            let (answers, out) = c.decide(&state, &questions).await?;
            Ok((prompts::sort_answers(&answers), out))
        };
        if comet_ai::is_decisions_model(&self.s.model) {
            return decide().await;
        }
        let chat = c
            .complete(
                &prompts::sort_messages(items),
                Options {
                    max_tokens: 40 * items.len() as u32 + 60,
                    temperature: 0.0,
                },
            )
            .await;
        match chat {
            Ok(out) => Ok((prompts::parse_sort(&out.text, items), out)),
            Err(e) if e.wants_decisions() => decide().await,
            Err(e) => Err(e),
        }
    }
}

/// The provider when AI is on and a key is stored.
fn client(state: &AppState) -> Option<(Ai, AiSettings)> {
    let s = settings(state);
    if !s.enabled {
        return None;
    }
    let key = state.auth.secrets.get(KEY)?;
    let ai = Ai {
        http: state.http.clone(),
        key,
        s: s.clone(),
    };
    Some((ai, s))
}

fn require(
    state: &AppState,
    feature_on: impl Fn(&AiSettings) -> bool,
) -> CmdResult<(Ai, AiSettings)> {
    let (c, s) = client(state).ok_or(CmdError {
        kind: "ai_off",
        message: "AI is off. Turn it on in Settings › AI.".into(),
    })?;
    if !feature_on(&s) {
        return Err(CmdError {
            kind: "ai_off",
            message: "This AI feature is off in Settings › AI.".into(),
        });
    }
    Ok((c, s))
}

fn ai_error(state: &AppState, e: comet_ai::Error) -> CmdError {
    if e.is_auth() {
        let _ = state.store().set_setting("ai.key_error", &e.to_string());
    }
    let kind = if e.is_auth() { "ai_auth" } else { "ai" };
    CmdError {
        kind,
        message: e.to_string(),
    }
}

/// Logs a finished call and clears any old key error.
fn log(
    state: &AppState,
    s: &AiSettings,
    c: &Completion,
    feature: &str,
    account: Option<&str>,
    emails: i64,
) {
    let store = state.store();
    let _ = store.set_setting("ai.key_error", "");
    let _ = store.log_ai_usage(&AiUsage {
        at: now_ms(),
        account_id: account.map(str::to_string),
        feature: feature.into(),
        model: c.model.clone(),
        input_tokens: c.input_tokens,
        output_tokens: c.output_tokens,
        cost_usd: c.cost(&s.prices),
        emails,
        kept: emails,
    });
}

// ---- sorting --------------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SortMove {
    pub to: String,
    /// Gmail's category for the moved conversations, when they shared one.
    pub from_category: Option<String>,
    pub count: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SortReport {
    pub sorted: usize,
    pub moves: Vec<SortMove>,
}

fn sort_item(n: usize, t: &Thread) -> SortItem {
    let from = if t.last_from_name.is_empty() {
        t.last_from_email.clone()
    } else {
        format!("{} <{}>", t.last_from_name, t.last_from_email)
    };
    SortItem {
        id: (n + 1).to_string(),
        from,
        subject: t.subject.clone(),
        preview: t.snippet.clone(),
        category: t.category.clone(),
    }
}

/// Sends the unsure conversations to the model, newest first, and files them where it says.
pub async fn sort_pending(state: &AppState, limit: usize) -> CmdResult<SortReport> {
    let Ok(_one_at_a_time) = state.sorting.try_lock() else {
        return Ok(SortReport::default());
    };
    let (client, s) = require(state, |s| s.sorting)?;
    let pending = state.store().ai_pending_threads(limit)?;
    let mut by_account: BTreeMap<String, Vec<Thread>> = BTreeMap::new();
    for t in pending {
        by_account.entry(t.account_id.clone()).or_default().push(t);
    }
    let mut report = SortReport::default();
    let mut moves: BTreeMap<(String, Option<String>), usize> = BTreeMap::new();
    for (account, threads) in by_account {
        for batch in threads.chunks(SORT_BATCH) {
            let items: Vec<SortItem> = batch
                .iter()
                .enumerate()
                .map(|(n, t)| sort_item(n, t))
                .collect();
            let (answers, out) = client.sort(&items).await.map_err(|e| ai_error(state, e))?;
            let store = state.store();
            for (item, t) in items.iter().zip(batch) {
                // Something else may have decided it since: an override or the user's own move.
                let Ok(Some(now)) = store.thread(&account, &t.id) else {
                    continue;
                };
                if now.kind_source == "override" {
                    store.set_thread_kind(&account, &t.id, &now.kind, "override")?;
                    continue;
                }
                match answers.get(&item.id) {
                    Some(kind) => {
                        store.set_thread_kind(&account, &t.id, kind, "ai")?;
                        report.sorted += 1;
                        if *kind != now.kind {
                            *moves
                                .entry((kind.clone(), now.category.clone()))
                                .or_default() += 1;
                        }
                    }
                    // Not answered: keep the rules' guess rather than asking again forever.
                    None => store.set_thread_kind(&account, &t.id, &now.kind, &now.kind_source)?,
                }
            }
            drop(store);
            log(
                state,
                &s,
                &out,
                "sorting",
                Some(&account),
                answers.len() as i64,
            );
        }
    }
    report.moves = moves
        .into_iter()
        .map(|((to, from_category), count)| SortMove {
            to,
            from_category,
            count,
        })
        .collect();
    report.moves.sort_by(|a, b| b.count.cmp(&a.count));
    Ok(report)
}

/// After each sync: sorts what the rules left unsure, quietly, when AI sorting is on.
pub async fn after_sync(sync: &Syncer) {
    if client(&sync.state).is_none_or(|(_, s)| !s.sorting) {
        return;
    }
    match sort_pending(&sync.state, 200).await {
        Ok(r) if r.sorted > 0 => (sync.emit)("mail-changed", serde_json::Value::Null),
        Ok(_) => {}
        Err(e) => eprintln!("comet: AI sorting skipped: {}", e.message),
    }
}

/// The user moved a sender: count the AI-sorted conversations that move as corrections.
pub fn record_corrections(state: &AppState, threads: &[(String, String)], to_kind: &str) {
    let store = state.store();
    for (account, id) in threads {
        if let Ok(Some(t)) = store.thread(account, id) {
            if t.kind_source == "ai" && t.kind != to_kind {
                let _ = store.record_ai_correction(account, id, &t.kind, to_kind);
            }
        }
    }
}

// ---- writing and summaries --------------------------------------------------------------------

fn readable(m: &Message) -> String {
    let body = m.body_text.clone().unwrap_or_else(|| m.snippet.clone());
    // Drop the quoted history every reply carries; the earlier messages are sent on their own.
    let mut out = vec![];
    for line in body.lines() {
        let l = line.trim_start();
        if l.starts_with('>') {
            continue;
        }
        if l.starts_with("On ") && l.ends_with("wrote:") {
            break;
        }
        out.push(line);
    }
    out.join("\n").trim().to_string()
}

fn thread_messages(msgs: &[Message]) -> Vec<ThreadMessage> {
    msgs.iter()
        .filter(|m| !m.has("DRAFT"))
        .map(|m| ThreadMessage {
            from: if m.from.name.is_empty() {
                m.from.email.clone()
            } else {
                m.from.name.clone()
            },
            date: Local
                .timestamp_millis_opt(m.internal_date)
                .single()
                .map(|d| d.format("%a %-d %b %Y %H:%M").to_string())
                .unwrap_or_default(),
            text: readable(m),
        })
        .collect()
}

/// The name the user signs with: from their own sent mail, else the address.
fn own_name(msgs: &[Message], account: &str) -> String {
    msgs.iter()
        .find(|m| m.from.email.eq_ignore_ascii_case(account) && !m.from.name.is_empty())
        .map(|m| m.from.name.clone())
        .unwrap_or_else(|| account.split('@').next().unwrap_or(account).to_string())
}

pub async fn write(
    state: &AppState,
    account: &str,
    thread_id: Option<&str>,
    instruction: &str,
    draft: &str,
) -> CmdResult<String> {
    let (client, s) = require(state, |s| s.write)?;
    let msgs = match thread_id {
        Some(t) => state.store().thread_messages(account, t)?,
        None => vec![],
    };
    let context = (!msgs.is_empty()).then(|| prompts::render_thread(&thread_messages(&msgs), 6000));
    let instruction = if instruction.trim().is_empty() {
        "Make it clear and friendly."
    } else {
        instruction.trim()
    };
    let out = client
        .writer()
        .complete(
            &prompts::write_messages(
                instruction,
                draft,
                context.as_deref(),
                &own_name(&msgs, account),
            ),
            Options {
                max_tokens: 900,
                temperature: 0.5,
            },
        )
        .await
        .map_err(|e| ai_error(state, e))?;
    log(state, &s, &out, "write", Some(account), 0);
    Ok(out.text)
}

/// A two-line summary for a long thread, written once and again only when the thread grows.
pub async fn summary(
    state: &AppState,
    account: &str,
    thread_id: &str,
) -> CmdResult<Option<String>> {
    let Some((client, s)) = client(state).filter(|(_, s)| s.summaries) else {
        return Ok(None);
    };
    let (thread, msgs, cached) = {
        let store = state.store();
        (
            store.thread(account, thread_id)?,
            store.thread_messages(account, thread_id)?,
            store.ai_summary(account, thread_id)?,
        )
    };
    let Some(thread) = thread else {
        return Ok(None);
    };
    let msgs: Vec<Message> = msgs.into_iter().filter(|m| !m.has("DRAFT")).collect();
    let count = msgs.len() as i64;
    if count < SUMMARY_MIN_MESSAGES {
        return Ok(None);
    }
    if let Some((n, text)) = cached {
        if n == count {
            return Ok(Some(text));
        }
    }
    let out = client
        .writer()
        .complete(
            &prompts::summary_messages(&thread.subject, &thread_messages(&msgs)),
            Options {
                max_tokens: 160,
                temperature: 0.2,
            },
        )
        .await
        .map_err(|e| ai_error(state, e))?;
    state
        .store()
        .save_ai_summary(account, thread_id, count, &out.text)?;
    log(state, &s, &out, "summary", Some(account), 0);
    Ok(Some(out.text))
}

// ---- usage ----------------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayUsage {
    /// Local date, YYYY-MM-DD.
    pub date: String,
    pub sorting: i64,
    pub write: i64,
    pub summary: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Share {
    pub key: String,
    pub tokens: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageReport {
    pub days: i64,
    pub model: String,
    pub emails: i64,
    pub emails_before: i64,
    pub tokens: i64,
    pub tokens_before: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cost_usd: f64,
    /// Emails the user moved after the AI sorted them.
    pub corrections: i64,
    pub daily: Vec<DayUsage>,
    pub by_feature: Vec<Share>,
    pub by_account: Vec<Share>,
}

fn local_midnight(d: NaiveDate) -> i64 {
    Local
        .from_local_datetime(&d.and_hms_opt(0, 0, 0).unwrap())
        .earliest()
        .map(|t| t.timestamp_millis())
        .unwrap_or(0)
}

/// Usage over the last `days` days (today included), compared with the `days` before.
pub fn usage(state: &AppState, days: i64, today: NaiveDate) -> CmdResult<UsageReport> {
    let days = days.clamp(1, 365);
    let first = today - Days::days(days - 1);
    let start = local_midnight(first);
    let before = local_midnight(first - Days::days(days));
    let store = state.store();
    let rows = store.ai_usage_since(before)?;
    let corrections = store.ai_corrections_between(start, i64::MAX)?;
    drop(store);

    let mut r = UsageReport {
        days,
        model: settings(state).model,
        corrections,
        ..Default::default()
    };
    let mut daily: BTreeMap<NaiveDate, DayUsage> = (0..days)
        .map(|n| {
            let d = first + Days::days(n);
            (
                d,
                DayUsage {
                    date: d.format("%Y-%m-%d").to_string(),
                    ..Default::default()
                },
            )
        })
        .collect();
    let mut features: HashMap<String, i64> = HashMap::new();
    let mut accounts: HashMap<String, i64> = HashMap::new();
    for u in rows {
        let tokens = u.input_tokens + u.output_tokens;
        let emails = if u.feature == "sorting" { u.emails } else { 0 };
        if u.at < start {
            r.tokens_before += tokens;
            r.emails_before += emails;
            continue;
        }
        r.tokens += tokens;
        r.emails += emails;
        r.input_tokens += u.input_tokens;
        r.output_tokens += u.output_tokens;
        r.cost_usd += u.cost_usd;
        *features.entry(u.feature.clone()).or_default() += tokens;
        *accounts
            .entry(u.account_id.clone().unwrap_or_default())
            .or_default() += tokens;
        let day = Local
            .timestamp_millis_opt(u.at)
            .single()
            .map(|t| t.date_naive());
        if let Some(d) = day.and_then(|d| daily.get_mut(&d)) {
            match u.feature.as_str() {
                "sorting" => d.sorting += tokens,
                "write" => d.write += tokens,
                _ => d.summary += tokens,
            }
        }
    }
    r.daily = daily.into_values().collect();
    r.by_feature = ["sorting", "write", "summary"]
        .iter()
        .map(|f| Share {
            key: f.to_string(),
            tokens: features.get(*f).copied().unwrap_or(0),
        })
        .collect();
    let mut by_account: Vec<Share> = accounts
        .into_iter()
        .map(|(key, tokens)| Share { key, tokens })
        .collect();
    by_account.sort_by(|a, b| b.tokens.cmp(&a.tokens).then(a.key.cmp(&b.key)));
    r.by_account = by_account;
    Ok(r)
}

// ---- commands -------------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPatch {
    pub enabled: Option<bool>,
    pub provider: Option<ProviderKind>,
    pub base_url: Option<String>,
    pub model: Option<String>,
    pub chat_model: Option<String>,
    pub sorting: Option<bool>,
    pub write: Option<bool>,
    pub summaries: Option<bool>,
}

pub fn update(state: &AppState, p: AiPatch) -> CmdResult<AiSettings> {
    {
        let store = state.store();
        let b = |v: bool| if v { "true" } else { "false" };
        if let Some(v) = p.enabled {
            if v && state.auth.secrets.get(KEY).is_none() {
                return Err(CmdError::invalid("Add an API key first."));
            }
            store.set_setting("ai.enabled", b(v))?;
        }
        if let Some(v) = p.provider {
            store.set_setting(
                "ai.provider",
                if v == ProviderKind::Custom {
                    "custom"
                } else {
                    "openrouter"
                },
            )?;
        }
        if let Some(v) = p.base_url {
            let v = v.trim();
            if !v.is_empty()
                && !(v.starts_with("https://")
                    || v.starts_with("http://localhost")
                    || v.starts_with("http://127.0.0.1"))
            {
                return Err(CmdError::invalid("The base URL must start with https://"));
            }
            store.set_setting("ai.base_url", v.trim_end_matches('/'))?;
        }
        if let Some(v) = p.model {
            store.set_setting("ai.model", v.trim())?;
        }
        if let Some(v) = p.chat_model {
            store.set_setting("ai.chat_model", v.trim())?;
        }
        if let Some(v) = p.sorting {
            store.set_setting("ai.sorting", b(v))?;
        }
        if let Some(v) = p.write {
            store.set_setting("ai.write", b(v))?;
        }
        if let Some(v) = p.summaries {
            store.set_setting("ai.summaries", b(v))?;
        }
    }
    Ok(settings(state))
}

/// Tries the key with a tiny request, then keeps it in the Keychain and turns AI on.
pub async fn set_key(state: &AppState, key: &str) -> CmdResult<AiSettings> {
    let key = key.trim();
    if key.is_empty() {
        return Err(CmdError::invalid("Paste an API key."));
    }
    let s = settings(state);
    if s.base_url.is_empty() {
        return Err(CmdError::invalid("Add the provider's base URL first."));
    }
    // One made-up email through the sorting path: proves the key and the sorting model at once.
    let probe = Ai {
        http: state.http.clone(),
        key: key.to_string(),
        s: s.clone(),
    };
    let sample = SortItem {
        id: "1".into(),
        from: "Comet <hello@example.com>".into(),
        subject: "Checking your key".into(),
        preview: "This is a test.".into(),
        category: None,
    };
    probe
        .sort(std::slice::from_ref(&sample))
        .await
        .map_err(|e| CmdError {
            kind: if e.is_auth() { "ai_auth" } else { "ai" },
            message: e.to_string(),
        })?;
    state.auth.secrets.set(KEY, key).map_err(|e| CmdError {
        kind: "keychain",
        message: e,
    })?;
    let store = state.store();
    store.set_setting("ai.key_hint", &key_hint(key))?;
    store.set_setting("ai.key_error", "")?;
    store.set_setting("ai.enabled", "true")?;
    drop(store);
    Ok(settings(state))
}

pub fn remove_key(state: &AppState) -> CmdResult<AiSettings> {
    state.auth.secrets.delete(KEY).map_err(|e| CmdError {
        kind: "keychain",
        message: e,
    })?;
    let store = state.store();
    store.set_setting("ai.key_hint", "")?;
    store.set_setting("ai.key_error", "")?;
    store.set_setting("ai.enabled", "false")?;
    store.clear_ai_pending()?;
    drop(store);
    Ok(settings(state))
}

#[tauri::command(async)]
pub fn ai_settings(state: State<'_, Arc<AppState>>) -> AiSettings {
    settings(&state)
}

#[tauri::command(async)]
pub fn ai_update(state: State<'_, Arc<AppState>>, patch: AiPatch) -> CmdResult<AiSettings> {
    update(&state, patch)
}

#[tauri::command]
pub async fn ai_set_key(state: State<'_, Arc<AppState>>, key: String) -> CmdResult<AiSettings> {
    set_key(&state, &key).await
}

#[tauri::command(async)]
pub fn ai_remove_key(state: State<'_, Arc<AppState>>) -> CmdResult<AiSettings> {
    remove_key(&state)
}

#[tauri::command]
pub async fn ai_sort_now(sync: State<'_, Arc<Syncer>>) -> CmdResult<SortReport> {
    let r = sort_pending(&sync.state, 200).await?;
    if r.sorted > 0 {
        (sync.emit)("mail-changed", serde_json::Value::Null);
    }
    Ok(r)
}

#[tauri::command]
pub async fn ai_write(
    state: State<'_, Arc<AppState>>,
    account: String,
    thread_id: Option<String>,
    instruction: String,
    draft: String,
) -> CmdResult<String> {
    write(&state, &account, thread_id.as_deref(), &instruction, &draft).await
}

#[tauri::command]
pub async fn ai_summary(
    state: State<'_, Arc<AppState>>,
    account: String,
    thread_id: String,
) -> CmdResult<Option<String>> {
    summary(&state, &account, &thread_id).await
}

#[tauri::command(async)]
pub fn ai_usage(state: State<'_, Arc<AppState>>, days: i64) -> CmdResult<UsageReport> {
    usage(&state, days, Local::now().date_naive())
}
