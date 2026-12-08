//! Unsubscribing from a sender using its List-Unsubscribe header (RFC 2369 / RFC 8058).

use comet_gmail::mime::{self, Outgoing};
use comet_store::{Addr, Message};
use serde::Serialize;

use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Targets {
    pub https: Option<String>,
    pub mailto: Option<String>,
}

/// Pulls the https and mailto targets out of `<https://…>, <mailto:…>`.
pub fn targets(header: &str) -> Targets {
    let mut t = Targets { https: None, mailto: None };
    for part in header.split(',') {
        let v = part.trim().trim_start_matches('<').trim_end_matches('>').trim();
        if v.starts_with("https://") && t.https.is_none() {
            t.https = Some(v.to_string());
        } else if v.to_lowercase().starts_with("mailto:") && t.mailto.is_none() {
            t.mailto = Some(v.to_string());
        }
    }
    t
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "how", rename_all = "camelCase")]
pub enum Unsubscribed {
    /// Done in the background with a one-click POST.
    OneClick,
    /// Done by sending the list's unsubscribe email.
    Email,
    /// The sender only offers a web page; the UI opens it.
    OpenPage { url: String },
    /// No List-Unsubscribe header: the UI offers to mute instead.
    Unavailable,
}

pub async fn unsubscribe(state: &AppState, m: &Message) -> Result<Unsubscribed, comet_gmail::Error> {
    let Some(header) = &m.list_unsubscribe else { return Ok(Unsubscribed::Unavailable) };
    let t = targets(header);
    if let (Some(url), true) = (&t.https, m.list_unsubscribe_post) {
        let resp = state
            .auth
            .http
            .post(url)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body("List-Unsubscribe=One-Click")
            .send()
            .await;
        if resp.is_ok_and(|r| r.status().is_success()) {
            return Ok(Unsubscribed::OneClick);
        }
    }
    if let Some(mailto) = &t.mailto {
        let url = url::Url::parse(mailto).map_err(|e| comet_gmail::Error::Other(e.to_string()))?;
        let to = url.path().to_string();
        let subject = url
            .query_pairs()
            .find(|(k, _)| k.eq_ignore_ascii_case("subject"))
            .map(|(_, v)| v.to_string())
            .unwrap_or_else(|| "unsubscribe".into());
        let body = url
            .query_pairs()
            .find(|(k, _)| k.eq_ignore_ascii_case("body"))
            .map(|(_, v)| v.to_string())
            .unwrap_or_else(|| "unsubscribe".into());
        let raw = mime::build(&Outgoing {
            from: Addr { name: String::new(), email: m.account_id.clone() },
            to: vec![Addr { name: String::new(), email: to }],
            subject,
            text: body.clone(),
            html: format!("<p>{body}</p>"),
            ..Default::default()
        })?;
        state.gmail.send(&m.account_id, &raw, None).await?;
        return Ok(Unsubscribed::Email);
    }
    if let Some(url) = t.https {
        return Ok(Unsubscribed::OpenPage { url });
    }
    Ok(Unsubscribed::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_targets() {
        let t = targets("<mailto:u@list.example?subject=stop>, <https://list.example/u/1>");
        assert_eq!(t.https.as_deref(), Some("https://list.example/u/1"));
        assert_eq!(t.mailto.as_deref(), Some("mailto:u@list.example?subject=stop"));
        assert_eq!(targets("<http://insecure.example/u>"), Targets { https: None, mailto: None });
    }
}
