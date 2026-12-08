//! Accounts: the BYO OAuth client, connecting through the browser, renaming and disconnecting.

use comet_gmail::oauth::{self, AccessToken, Loopback, OAuthClient};
use comet_store::Account;
use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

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

#[tauri::command]
pub fn oauth_client_status(state: State<'_, Arc<AppState>>) -> ClientStatus {
    let c = state.auth.client();
    ClientStatus { configured: c.is_some(), client_id_hint: c.map(|c| elide(&c.client_id)) }
}

#[tauri::command]
pub fn oauth_client_set(state: State<'_, Arc<AppState>>, client_id: String, client_secret: String) -> CmdResult<ClientStatus> {
    let client = OAuthClient { client_id: client_id.trim().into(), client_secret: client_secret.trim().into() };
    client.validate().map_err(CmdError::invalid)?;
    state.auth.set_client(&client)?;
    Ok(ClientStatus { configured: true, client_id_hint: Some(elide(&client.client_id)) })
}

#[tauri::command]
pub fn accounts_list(state: State<'_, Arc<AppState>>) -> CmdResult<Vec<Account>> {
    Ok(state.store().accounts()?)
}

/// Opens Google's consent page in the browser and waits for the loopback redirect.
pub async fn connect(state: &AppState, open: impl FnOnce(&str) -> Result<(), String>, login_hint: Option<String>) -> CmdResult<Account> {
    let client = state.auth.client().ok_or(comet_gmail::Error::NoClient)?;
    let lb = Loopback::bind().await.map_err(CmdError::from)?;
    let (verifier, challenge) = oauth::pkce();
    let st = oauth::random_state();
    let url = oauth::auth_url(&state.auth.endpoints, &client, &lb.redirect_uri, &challenge, &st, login_hint.as_deref());
    let redirect = lb.redirect_uri.clone();
    open(&url).map_err(|e| CmdError { kind: "oauth", message: format!("Couldn't open the browser: {e}") })?;
    let code = lb.wait_for_code(&st, Duration::from_secs(300)).await?;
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

#[tauri::command]
pub async fn account_connect(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    sync: State<'_, Arc<Syncer>>,
    login_hint: Option<String>,
) -> CmdResult<Account> {
    use tauri_plugin_opener::OpenerExt;
    let opener = app.clone();
    let account = connect(&state, move |url| opener.opener().open_url(url, None::<&str>).map_err(|e| e.to_string()), login_hint).await?;
    let _ = app.emit("accounts-changed", ());
    let sync = sync.inner().clone();
    let id = account.id.clone();
    tauri::async_runtime::spawn(async move { sync.sync_account(&id).await });
    Ok(account)
}

#[tauri::command]
pub async fn account_disconnect(app: AppHandle, state: State<'_, Arc<AppState>>, id: String) -> CmdResult<()> {
    state.auth.forget(&id).await?;
    state.store().delete_account(&id)?;
    let _ = app.emit("accounts-changed", ());
    Ok(())
}

#[tauri::command]
pub fn account_rename(app: AppHandle, state: State<'_, Arc<AppState>>, id: String, name: String) -> CmdResult<()> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 24 {
        return Err(CmdError::invalid("Use 1 to 24 characters"));
    }
    state.store().rename_account(&id, name)?;
    let _ = app.emit("accounts-changed", ());
    Ok(())
}
