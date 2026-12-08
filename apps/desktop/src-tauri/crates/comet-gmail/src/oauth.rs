//! Bring-your-own Google OAuth client: the "Desktop app" flow with PKCE over a loopback port.
//! Each user creates their own client in Google Cloud, so no Comet secret ships in the app.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rand::RngExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::Error;

pub const SCOPES: &[&str] = &["https://www.googleapis.com/auth/gmail.modify"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OAuthClient {
    pub client_id: String,
    pub client_secret: String,
}

impl OAuthClient {
    /// Checks the shape of what the user pasted, so typos fail before the browser opens.
    pub fn validate(&self) -> Result<(), String> {
        if !self.client_id.trim().ends_with(".apps.googleusercontent.com") {
            return Err("A client ID ends with .apps.googleusercontent.com".into());
        }
        if self.client_secret.trim().len() < 8 {
            return Err("Paste the client secret from the same OAuth client".into());
        }
        Ok(())
    }
}

#[derive(Debug, Clone)]
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub revoke: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Endpoints {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub expires_in: i64,
    pub refresh_token: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AccessToken {
    pub token: String,
    pub expires_at: i64,
}

pub fn pkce() -> (String, String) {
    let bytes: [u8; 32] = rand::rng().random();
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

pub fn random_state() -> String {
    let bytes: [u8; 16] = rand::rng().random();
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn auth_url(ep: &Endpoints, client: &OAuthClient, redirect: &str, challenge: &str, state: &str, login_hint: Option<&str>) -> String {
    let mut url = url::Url::parse(&ep.auth).expect("valid auth endpoint");
    {
        let mut q = url.query_pairs_mut();
        q.append_pair("client_id", client.client_id.trim())
            .append_pair("redirect_uri", redirect)
            .append_pair("response_type", "code")
            .append_pair("scope", &SCOPES.join(" "))
            .append_pair("code_challenge", challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent select_account");
        if let Some(hint) = login_hint {
            q.append_pair("login_hint", hint);
        }
    }
    url.into()
}

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Comet</title>\
<body style=\"background:#08090a;color:#d0d6e0;font:15px/24px -apple-system,system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0\">\
<div style=\"text-align:center\"><div style=\"color:#f7f8f8;font-size:20px;margin-bottom:8px\">You're connected</div>\
You can close this tab and return to Comet.</div>";

const FAIL_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Comet</title>\
<body style=\"background:#08090a;color:#d0d6e0;font:15px/24px -apple-system,system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0\">\
<div style=\"text-align:center\"><div style=\"color:#f7f8f8;font-size:20px;margin-bottom:8px\">Google didn't connect</div>\
Return to Comet to try again.</div>";

/// A loopback listener waiting for Google's redirect.
pub struct Loopback {
    listener: TcpListener,
    pub redirect_uri: String,
}

impl Loopback {
    pub async fn bind() -> Result<Self, Error> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let port = listener.local_addr()?.port();
        Ok(Loopback { listener, redirect_uri: format!("http://127.0.0.1:{port}") })
    }

    /// Waits for the redirect and returns the authorization code. Ignores stray requests
    /// (favicon, probes) until one carries our state.
    pub async fn wait_for_code(self, state: &str, timeout: Duration) -> Result<String, Error> {
        tokio::time::timeout(timeout, async {
            loop {
                let (mut sock, _) = self.listener.accept().await?;
                let mut buf = vec![0u8; 8192];
                let n = sock.read(&mut buf).await?;
                let req = String::from_utf8_lossy(&buf[..n]);
                let path = req.split_whitespace().nth(1).unwrap_or("/");
                let url = url::Url::parse(&format!("http://127.0.0.1{path}")).map_err(|e| Error::OAuth(e.to_string()))?;
                let get = |k: &str| url.query_pairs().find(|(key, _)| key == k).map(|(_, v)| v.to_string());
                if get("state").as_deref() != Some(state) {
                    let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                    continue;
                }
                let (page, result) = match (get("code"), get("error")) {
                    (Some(code), _) => (DONE_PAGE, Ok(code)),
                    (_, Some(err)) => (FAIL_PAGE, Err(Error::OAuth(if err == "access_denied" { "You cancelled in the browser".into() } else { err }))),
                    _ => (FAIL_PAGE, Err(Error::OAuth("Google sent no code".into()))),
                };
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
                    page.len()
                );
                let _ = sock.write_all(resp.as_bytes()).await;
                let _ = sock.shutdown().await;
                return result;
            }
        })
        .await
        .map_err(|_| Error::OAuth("Timed out waiting for the browser".into()))?
    }
}

pub async fn exchange_code(
    http: &reqwest::Client,
    ep: &Endpoints,
    client: &OAuthClient,
    code: &str,
    verifier: &str,
    redirect: &str,
) -> Result<TokenResponse, Error> {
    let resp = http
        .post(&ep.token)
        .form(&[
            ("code", code),
            ("client_id", client.client_id.trim()),
            ("client_secret", client.client_secret.trim()),
            ("code_verifier", verifier),
            ("redirect_uri", redirect),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await?;
    token_result(resp).await
}

pub async fn refresh(
    http: &reqwest::Client,
    ep: &Endpoints,
    client: &OAuthClient,
    refresh_token: &str,
) -> Result<TokenResponse, Error> {
    let resp = http
        .post(&ep.token)
        .form(&[
            ("client_id", client.client_id.trim()),
            ("client_secret", client.client_secret.trim()),
            ("refresh_token", refresh_token),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await?;
    token_result(resp).await
}

/// Revokes a token at Google, which signs Comet out of the account everywhere. A token Google
/// no longer knows counts as revoked.
pub async fn revoke(http: &reqwest::Client, ep: &Endpoints, token: &str) -> Result<(), Error> {
    let resp = http.post(&ep.revoke).form(&[("token", token)]).send().await?;
    let status = resp.status();
    if status.is_success() {
        return Ok(());
    }
    let body = resp.text().await.unwrap_or_default();
    if status.as_u16() == 400 && body.contains("invalid_token") {
        return Ok(());
    }
    Err(Error::OAuth(format!("Google didn't revoke the token ({status})")))
}

async fn token_result(resp: reqwest::Response) -> Result<TokenResponse, Error> {
    if resp.status().is_success() {
        return Ok(resp.json().await?);
    }
    #[derive(Deserialize)]
    struct E {
        error: String,
        error_description: Option<String>,
    }
    let status = resp.status();
    let e: Option<E> = resp.json().await.ok();
    Err(match e {
        Some(E { error, .. }) if error == "invalid_grant" => Error::Revoked,
        Some(E { error, error_description }) => Error::OAuth(error_description.unwrap_or(error)),
        None => Error::OAuth(format!("token endpoint returned {status}")),
    })
}
