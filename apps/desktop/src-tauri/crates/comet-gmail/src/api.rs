//! A small Gmail REST client: only the calls Comet needs, with token refresh and retries.

use base64::Engine;
use base64::engine::general_purpose::{URL_SAFE, URL_SAFE_NO_PAD};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::time::Instant;

use crate::auth::Auth;
use crate::{Error, Result};

pub const GMAIL_BASE: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

#[derive(Clone)]
pub struct Gmail {
    pub base: String,
    pub auth: Arc<Auth>,
    pace: Arc<Pace>,
    pauses: Arc<Pauses>,
}

/// Gmail allows 15,000 quota units per user per minute, and a message fetch costs 5. One request
/// every 25 ms keeps a full sync near 12,000 a minute, with room for everything else.
pub const REQUEST_GAP: Duration = Duration::from_millis(25);

/// Spaces requests out: each one waits until `gap` after the one before.
pub struct Pace {
    gap: Duration,
    next: tokio::sync::Mutex<Instant>,
}

impl Pace {
    pub fn new(gap: Duration) -> Self {
        Pace { gap, next: tokio::sync::Mutex::new(Instant::now()) }
    }

    pub async fn wait(&self) {
        if self.gap.is_zero() {
            return;
        }
        let at = {
            let mut next = self.next.lock().await;
            let at = (*next).max(Instant::now());
            *next = at + self.gap;
            at
        };
        tokio::time::sleep_until(at).await;
    }
}

/// Accounts Gmail told to slow down, and until when. The quota is per account, so when one request
/// runs into it the account's others wait too, instead of each spending what little refills.
#[derive(Default)]
struct Pauses(Mutex<HashMap<String, Instant>>);

impl Pauses {
    fn until(&self, account: &str) -> Option<Instant> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).get(account).copied().filter(|t| *t > Instant::now())
    }

    /// Pauses an account for `wait`. Never shortens a longer pause.
    fn pause(&self, account: &str, wait: Duration) {
        let until = Instant::now() + wait;
        let mut pauses = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let at = pauses.entry(account.to_string()).or_insert(until);
        *at = (*at).max(until);
    }

    /// Waits until the account isn't paused, including pauses that start or grow meanwhile.
    async fn wait(&self, account: &str) {
        while let Some(until) = self.until(account) {
            tokio::time::sleep_until(until).await;
        }
    }
}

/// Gmail reports an exhausted quota as 429, or as 403 with a rate-limit reason.
fn rate_limited(status: u16, body: &Value) -> bool {
    if status == 429 {
        return true;
    }
    if status != 403 {
        return false;
    }
    let e = &body["error"];
    let reasons = e["errors"].as_array().into_iter().flatten().filter_map(|r| r["reason"].as_str());
    let message = e["message"].as_str().unwrap_or_default();
    e["status"] == "RESOURCE_EXHAUSTED"
        || reasons.into_iter().any(|r| r == "rateLimitExceeded" || r == "userRateLimitExceeded")
        || message.contains("Quota exceeded")
        || message.contains("Rate Limit Exceeded")
}

/// How long to wait before retry `attempt`: what Gmail asked for, else doubling from 2 s.
fn rate_limit_wait(retry_after: Option<&str>, attempt: u32) -> Duration {
    retry_after
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map(|s| Duration::from_secs(s.min(60)))
        .unwrap_or_else(|| Duration::from_secs(2u64.pow(attempt).min(32)))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub email_address: String,
    pub history_id: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MessageRef {
    pub id: String,
    pub thread_id: String,
    #[serde(default)]
    pub label_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawMessage {
    pub id: String,
    pub thread_id: String,
    #[serde(default)]
    pub label_ids: Vec<String>,
    #[serde(default)]
    pub snippet: String,
    pub internal_date: String,
    pub raw: String,
}

impl RawMessage {
    pub fn bytes(&self) -> Result<Vec<u8>> {
        URL_SAFE
            .decode(self.raw.as_bytes())
            .or_else(|_| URL_SAFE_NO_PAD.decode(self.raw.trim_end_matches('=').as_bytes()))
            .map_err(|e| Error::Other(format!("bad base64 in message {}: {e}", self.id)))
    }
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    #[serde(default)]
    pub history: Vec<HistoryRecord>,
    pub history_id: String,
    pub next_page_token: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRecord {
    #[serde(default)]
    pub messages_added: Vec<HistoryMessage>,
    #[serde(default)]
    pub messages_deleted: Vec<HistoryMessage>,
    #[serde(default)]
    pub labels_added: Vec<HistoryMessage>,
    #[serde(default)]
    pub labels_removed: Vec<HistoryMessage>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryMessage {
    pub message: MessageRef,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sent {
    pub id: String,
    pub thread_id: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Draft {
    pub id: String,
    pub message: MessageRef,
}

pub fn encode_raw(raw: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(raw)
}

impl Gmail {
    pub fn new(auth: Arc<Auth>) -> Self {
        Gmail { base: GMAIL_BASE.into(), auth, pace: Arc::new(Pace::new(REQUEST_GAP)), pauses: Default::default() }
    }

    /// For tests against a fake Gmail: no pacing.
    pub fn with_base(auth: Arc<Auth>, base: impl Into<String>) -> Self {
        Gmail { base: base.into(), auth, pace: Arc::new(Pace::new(Duration::ZERO)), pauses: Default::default() }
    }

    async fn call<T: DeserializeOwned>(
        &self,
        account: &str,
        method: reqwest::Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<T> {
        let url = format!("{}{}", self.base, path);
        let mut attempt = 0;
        loop {
            attempt += 1;
            self.pauses.wait(account).await;
            let token = self.auth.access_token(account).await?;
            self.pace.wait().await;
            let mut req = self.auth.http.request(method.clone(), &url).bearer_auth(&token).query(query);
            if let Some(b) = body {
                req = req.json(b);
            }
            let resp = match req.send().await {
                Ok(r) => r,
                Err(e) if attempt < 3 && (e.is_timeout() || e.is_connect()) => {
                    tokio::time::sleep(Duration::from_millis(400 * attempt)).await;
                    continue;
                }
                Err(e) => return Err(e.into()),
            };
            let status = resp.status().as_u16();
            if (200..300).contains(&status) {
                let text = resp.text().await?;
                let text = if text.trim().is_empty() { "null".to_string() } else { text };
                return Ok(serde_json::from_str(&text)?);
            }
            if status == 401 && attempt < 2 {
                self.auth.invalidate(account).await;
                continue;
            }
            let retry_after = resp
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .map(String::from);
            let body = resp.json::<Value>().await.unwrap_or(Value::Null);
            if rate_limited(status, &body) {
                // A per-minute quota: waits of 2, 4, 8, 16 and 32 s span the minute it refills in.
                if attempt < 6 {
                    self.pauses.pause(account, rate_limit_wait(retry_after.as_deref(), attempt as u32));
                    continue;
                }
                return Err(Error::RateLimited);
            }
            if status >= 500 && attempt < 4 {
                tokio::time::sleep(Duration::from_millis(500 * 2u64.pow(attempt as u32))).await;
                continue;
            }
            let message = body["error"]["message"].as_str().map(String::from).unwrap_or_default();
            return Err(Error::Api { status, message });
        }
    }

    pub async fn profile(&self, account: &str) -> Result<Profile> {
        self.call(account, reqwest::Method::GET, "/profile", &[], None).await
    }

    /// One page of message ids matching a Gmail search.
    pub async fn list_messages(
        &self,
        account: &str,
        q: &str,
        page_token: Option<&str>,
        max: u32,
    ) -> Result<(Vec<MessageRef>, Option<String>)> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Page {
            #[serde(default)]
            messages: Vec<MessageRef>,
            next_page_token: Option<String>,
        }
        let mut query = vec![("q", q.to_string()), ("maxResults", max.to_string())];
        if let Some(t) = page_token {
            query.push(("pageToken", t.to_string()));
        }
        let p: Page = self.call(account, reqwest::Method::GET, "/messages", &query, None).await?;
        Ok((p.messages, p.next_page_token))
    }

    pub async fn get_raw(&self, account: &str, id: &str) -> Result<RawMessage> {
        self.call(account, reqwest::Method::GET, &format!("/messages/{id}"), &[("format", "raw".into())], None)
            .await
    }

    /// The account's send-as addresses (its aliases), lowercased. `gmail.modify` covers this.
    pub async fn send_as(&self, account: &str) -> Result<Vec<String>> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Item {
            send_as_email: String,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct List {
            #[serde(default)]
            send_as: Vec<Item>,
        }
        let l: List = self.call(account, reqwest::Method::GET, "/settings/sendAs", &[], None).await?;
        Ok(l.send_as.into_iter().map(|i| i.send_as_email.to_lowercase()).collect())
    }

    pub async fn get_labels(&self, account: &str, id: &str) -> Result<MessageRef> {
        self.call(account, reqwest::Method::GET, &format!("/messages/{id}"), &[("format", "minimal".into())], None)
            .await
    }

    /// Changes since `start`. Gmail answers 404 when the cursor is older than about a week.
    pub async fn history(&self, account: &str, start: &str, page_token: Option<&str>) -> Result<HistoryPage> {
        let mut query = vec![("startHistoryId", start.to_string()), ("maxResults", "500".to_string())];
        if let Some(t) = page_token {
            query.push(("pageToken", t.to_string()));
        }
        match self.call::<HistoryPage>(account, reqwest::Method::GET, "/history", &query, None).await {
            Err(Error::Api { status: 404, .. }) => Err(Error::HistoryExpired),
            other => other,
        }
    }

    pub async fn modify_thread(&self, account: &str, thread: &str, add: &[&str], remove: &[&str]) -> Result<()> {
        let body = json!({ "addLabelIds": add, "removeLabelIds": remove });
        let _: Value = self
            .call(account, reqwest::Method::POST, &format!("/threads/{thread}/modify"), &[], Some(&body))
            .await?;
        Ok(())
    }

    pub async fn batch_modify(&self, account: &str, ids: &[String], add: &[&str], remove: &[&str]) -> Result<()> {
        for chunk in ids.chunks(1000) {
            let body = json!({ "ids": chunk, "addLabelIds": add, "removeLabelIds": remove });
            let _: Value = self.call(account, reqwest::Method::POST, "/messages/batchModify", &[], Some(&body)).await?;
        }
        Ok(())
    }

    pub async fn trash_thread(&self, account: &str, thread: &str) -> Result<()> {
        let _: Value =
            self.call(account, reqwest::Method::POST, &format!("/threads/{thread}/trash"), &[], None).await?;
        Ok(())
    }

    pub async fn untrash_thread(&self, account: &str, thread: &str) -> Result<()> {
        let _: Value =
            self.call(account, reqwest::Method::POST, &format!("/threads/{thread}/untrash"), &[], None).await?;
        Ok(())
    }

    pub async fn send(&self, account: &str, raw: &[u8], thread_id: Option<&str>) -> Result<Sent> {
        let mut body = json!({ "raw": encode_raw(raw) });
        if let Some(t) = thread_id {
            body["threadId"] = json!(t);
        }
        self.call(account, reqwest::Method::POST, "/messages/send", &[], Some(&body)).await
    }

    pub async fn save_draft(
        &self,
        account: &str,
        draft_id: Option<&str>,
        raw: &[u8],
        thread_id: Option<&str>,
    ) -> Result<Draft> {
        let mut message = json!({ "raw": encode_raw(raw) });
        if let Some(t) = thread_id {
            message["threadId"] = json!(t);
        }
        let body = json!({ "message": message });
        match draft_id {
            Some(id) => self.call(account, reqwest::Method::PUT, &format!("/drafts/{id}"), &[], Some(&body)).await,
            None => self.call(account, reqwest::Method::POST, "/drafts", &[], Some(&body)).await,
        }
    }

    pub async fn delete_draft(&self, account: &str, draft_id: &str) -> Result<()> {
        match self
            .call::<Value>(account, reqwest::Method::DELETE, &format!("/drafts/{draft_id}"), &[], None)
            .await
        {
            Ok(_) | Err(Error::Api { status: 404, .. }) => Ok(()),
            Err(e) => Err(e),
        }
    }

    pub async fn send_draft(&self, account: &str, draft_id: &str) -> Result<Sent> {
        let body = json!({ "id": draft_id });
        self.call(account, reqwest::Method::POST, "/drafts/send", &[], Some(&body)).await
    }
}
