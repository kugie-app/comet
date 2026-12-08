//! A small Gmail REST client: only the calls Comet needs, with token refresh and retries.

use base64::Engine;
use base64::engine::general_purpose::{URL_SAFE, URL_SAFE_NO_PAD};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;

use crate::auth::Auth;
use crate::{Error, Result};

pub const GMAIL_BASE: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

#[derive(Clone)]
pub struct Gmail {
    pub base: String,
    pub auth: Arc<Auth>,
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
        Gmail { base: GMAIL_BASE.into(), auth }
    }

    pub fn with_base(auth: Arc<Auth>, base: impl Into<String>) -> Self {
        Gmail { base: base.into(), auth }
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
            let token = self.auth.access_token(account).await?;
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
            if (status == 429 || status >= 500) && attempt < 4 {
                tokio::time::sleep(Duration::from_millis(500 * 2u64.pow(attempt as u32))).await;
                continue;
            }
            let message = resp
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v["error"]["message"].as_str().map(String::from))
                .unwrap_or_default();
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
