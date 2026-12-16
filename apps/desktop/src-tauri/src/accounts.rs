//! Accounts: the BYO OAuth client, connecting through the browser, renaming and disconnecting.

use comet_gmail::oauth::{self, AccessToken, Loopback, OAuthClient};
use comet_store::Account;
use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Notify;

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use crate::sync::Syncer;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStatus {
    pub configured: bool,
    /// The client ID with its middle elided, for display. The secret never leaves Rust.
    pub client_id_hint: Option<String>,
}

pub fn elide(client_id: &str) -> String {
    let id = client_id.trim();
    match id.split_once('.') {
        Some((head, rest)) if head.len() > 10 => format!("{}…{}.{rest}", &head[..4], &head[head.len() - 4..]),
        _ => id.to_string(),
    }
}

#[tauri::command(async)]
pub fn oauth_client_status(state: State<'_, Arc<AppState>>) -> ClientStatus {
    let c = state.auth.client();
    ClientStatus { configured: c.is_some(), client_id_hint: c.map(|c| elide(&c.client_id)) }
}

#[tauri::command(async)]
pub fn oauth_client_set(state: State<'_, Arc<AppState>>, client_id: String, client_secret: String) -> CmdResult<ClientStatus> {
    let client = OAuthClient { client_id: client_id.trim().into(), client_secret: client_secret.trim().into() };
    client.validate().map_err(CmdError::invalid)?;
    state.auth.set_client(&client)?;
    Ok(ClientStatus { configured: true, client_id_hint: Some(elide(&client.client_id)) })
}

#[tauri::command(async)]
pub fn accounts_list(state: State<'_, Arc<AppState>>) -> CmdResult<Vec<Account>> {
    Ok(state.store().accounts()?)
}

/// Wakes a connect that is waiting on the browser, so Cancel in the dialog stops it.
#[derive(Default)]
pub struct Connecting(pub Notify);

/// Opens Google's consent page in the browser and waits for the loopback redirect.
pub async fn connect(
    state: &AppState,
    open: impl FnOnce(&str) -> Result<(), String>,
    login_hint: Option<String>,
    cancel: &Notify,
) -> CmdResult<Account> {
    let client = state.auth.client().ok_or(comet_gmail::Error::NoClient)?;
    let lb = Loopback::bind().await.map_err(CmdError::from)?;
    let (verifier, challenge) = oauth::pkce();
    let st = oauth::random_state();
    let url = oauth::auth_url(&state.auth.endpoints, &client, &lb.redirect_uri, &challenge, &st, login_hint.as_deref());
    let redirect = lb.redirect_uri.clone();
    open(&url).map_err(|e| CmdError { kind: "oauth", message: format!("Couldn't open the browser: {e}") })?;
    let code = tokio::select! {
        code = lb.wait_for_code(&st, Duration::from_secs(600)) => code?,
        _ = cancel.notified() => return Err(CmdError { kind: "cancelled", message: "Cancelled".into() }),
    };
    let tokens = oauth::exchange_code(&state.auth.http, &state.auth.endpoints, &client, &code, &verifier, &redirect).await?;
    let refresh = tokens.refresh_token.clone().ok_or_else(|| CmdError {
        kind: "oauth",
        message: "Google didn't return a refresh token. Remove Comet's access at myaccount.google.com/permissions and try again.".into(),
    })?;
    // Who is this? Use the fresh access token to ask Gmail.
    let temp = AccessToken { token: tokens.access_token.clone(), expires_at: comet_store::now_ms() + tokens.expires_in * 1000 };
    state.auth.remember("pending", temp.clone()).await;
    let profile = state.gmail.profile("pending").await?;
    state.auth.invalidate("pending").await;
    let email = profile.email_address.to_lowercase();
    state.auth.store_refresh_token(&email, &refresh)?;
    state.auth.remember(&email, temp).await;
    let account = {
        let store = state.store();
        match store.account(&email)? {
            Some(existing) => existing,
            None => {
                let position = store.accounts()?.len() as i64;
                let a = Account::new(&email, position);
                store.upsert_account(&a)?;
                a
            }
        }
    };
    Ok(account)
}

/// Starts signing in. Emits `oauth-started` with the consent URL, so the dialog can show the
/// loopback port and offer "Open Google again" and "Copy link".
#[tauri::command]
pub async fn account_connect(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    sync: State<'_, Arc<Syncer>>,
    connecting: State<'_, Arc<Connecting>>,
    login_hint: Option<String>,
) -> CmdResult<Account> {
    use tauri_plugin_opener::OpenerExt;
    let opener = app.clone();
    let open = move |url: &str| {
        let _ = opener.emit("oauth-started", serde_json::json!({ "url": url }));
        opener.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
    };
    let account = connect(&state, open, login_hint, &connecting.0).await?;
    let _ = app.emit("accounts-changed", ());
    let sync = sync.inner().clone();
    let id = account.id.clone();
    tauri::async_runtime::spawn(async move { sync.sync_account(&id).await });
    Ok(account)
}

#[tauri::command(async)]
pub fn account_connect_cancel(connecting: State<'_, Arc<Connecting>>) {
    connecting.0.notify_waiters();
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledSend {
    pub summary: String,
    pub send_at: i64,
}

/// What disconnecting would do: the mail Gmail keeps, the cache cleared, the sends cancelled.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisconnectPreview {
    pub messages: i64,
    pub bytes: i64,
    pub scheduled: Vec<ScheduledSend>,
}

pub fn disconnect_preview(state: &AppState, id: &str) -> CmdResult<DisconnectPreview> {
    let store = state.store();
    let stats = store.account_stats(id)?;
    let scheduled = store
        .scheduled_outbox_for(id)?
        .into_iter()
        .map(|o| ScheduledSend { summary: o.summary, send_at: o.send_at })
        .collect();
    Ok(DisconnectPreview { messages: stats.messages, bytes: stats.bytes, scheduled })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Disconnected {
    pub bytes: i64,
    /// False when revoking was asked for but Google couldn't be reached; the account is gone
    /// from this Mac either way.
    pub revoked: bool,
}

/// Stops syncing an account and clears it from this Mac. Gmail keeps every message.
pub async fn disconnect(state: &AppState, id: &str, revoke: bool) -> CmdResult<Disconnected> {
    let bytes = state.store().account_stats(id)?.bytes;
    let revoked = if revoke { state.auth.revoke(id).await.is_ok() } else { false };
    state.auth.forget(id).await?;
    state.store().delete_account(id)?;
    Ok(Disconnected { bytes, revoked: revoke && revoked })
}

#[tauri::command(async)]
pub fn account_disconnect_preview(state: State<'_, Arc<AppState>>, id: String) -> CmdResult<DisconnectPreview> {
    disconnect_preview(&state, &id)
}

#[tauri::command]
pub async fn account_disconnect(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    id: String,
    revoke: Option<bool>,
) -> CmdResult<Disconnected> {
    let done = disconnect(&state, &id, revoke.unwrap_or(false)).await?;
    let _ = app.emit("accounts-changed", ());
    let _ = app.emit("mail-changed", ());
    Ok(done)
}

#[tauri::command(async)]
pub fn account_rename(app: AppHandle, state: State<'_, Arc<AppState>>, id: String, name: String) -> CmdResult<()> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 24 {
        return Err(CmdError::invalid("Use 1 to 24 characters"));
    }
    state.store().rename_account(&id, name)?;
    let _ = app.emit("accounts-changed", ());
    Ok(())
}

#[tauri::command(async)]
pub fn account_set_color(app: AppHandle, state: State<'_, Arc<AppState>>, id: String, color: i64) -> CmdResult<()> {
    if !(1..=3).contains(&color) {
        return Err(CmdError::invalid("Pick one of the three account colours"));
    }
    state.store().set_account_color(&id, color)?;
    let _ = app.emit("accounts-changed", ());
    Ok(())
}

#[tauri::command(async)]
pub fn account_make_default(app: AppHandle, state: State<'_, Arc<AppState>>, id: String) -> CmdResult<()> {
    state.store().make_default_account(&id)?;
    let _ = app.emit("accounts-changed", ());
    Ok(())
}

#[tauri::command(async)]
pub fn account_stats(state: State<'_, Arc<AppState>>, id: String) -> CmdResult<comet_store::AccountStats> {
    Ok(state.store().account_stats(&id)?)
}

/// Syncs again from Gmail from scratch, keeping the cache until fresh mail replaces it.
#[tauri::command(async)]
pub fn account_resync(app: AppHandle, state: State<'_, Arc<AppState>>, sync: State<'_, Arc<Syncer>>, id: String) -> CmdResult<()> {
    state.store().reset_history(&id)?;
    let _ = app.emit("accounts-changed", ());
    let sync = sync.inner().clone();
    tauri::async_runtime::spawn(async move { sync.sync_account(&id).await });
    Ok(())
}
