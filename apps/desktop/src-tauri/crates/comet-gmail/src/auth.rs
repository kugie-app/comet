//! Access tokens per account, refreshed from the Keychain's refresh token when they expire.

use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

use crate::oauth::{self, AccessToken, Endpoints, OAuthClient};
use crate::secrets::{self, Secrets};
use crate::{Error, Result};

pub struct Auth {
    pub http: reqwest::Client,
    pub endpoints: Endpoints,
    pub secrets: Arc<dyn Secrets>,
    cache: Mutex<HashMap<String, AccessToken>>,
}

impl Auth {
    pub fn new(http: reqwest::Client, endpoints: Endpoints, secrets: Arc<dyn Secrets>) -> Self {
        Auth { http, endpoints, secrets, cache: Mutex::new(HashMap::new()) }
    }

    pub fn client(&self) -> Option<OAuthClient> {
        serde_json::from_str(&self.secrets.get(secrets::client_key())?).ok()
    }

    pub fn set_client(&self, client: &OAuthClient) -> Result<()> {
        self.secrets
            .set(secrets::client_key(), &serde_json::to_string(client)?)
            .map_err(Error::Other)
    }

    pub fn store_refresh_token(&self, account: &str, refresh_token: &str) -> Result<()> {
        self.secrets.set(&secrets::token_key(account), refresh_token).map_err(Error::Other)
    }

    pub fn has_token(&self, account: &str) -> bool {
        self.secrets.get(&secrets::token_key(account)).is_some()
    }

    pub async fn remember(&self, account: &str, token: AccessToken) {
        self.cache.lock().await.insert(account.to_lowercase(), token);
    }

    /// Revokes the account's refresh token at Google. Does nothing when there is no token.
    pub async fn revoke(&self, account: &str) -> Result<()> {
        match self.secrets.get(&secrets::token_key(account)) {
            Some(token) => oauth::revoke(&self.http, &self.endpoints, &token).await,
            None => Ok(()),
        }
    }

    /// Forgets the account: drops the cached access token and deletes the refresh token.
    pub async fn forget(&self, account: &str) -> Result<()> {
        self.cache.lock().await.remove(&account.to_lowercase());
        self.secrets.delete(&secrets::token_key(account)).map_err(Error::Other)
    }

    /// A valid access token, refreshing it a minute before it expires.
    pub async fn access_token(&self, account: &str) -> Result<String> {
        let key = account.to_lowercase();
        let mut cache = self.cache.lock().await;
        let now = comet_store::now_ms();
        if let Some(t) = cache.get(&key) {
            if t.expires_at - 60_000 > now {
                return Ok(t.token.clone());
            }
        }
        let client = self.client().ok_or(Error::NoClient)?;
        let refresh = self.secrets.get(&secrets::token_key(&key)).ok_or(Error::NotConnected)?;
        let resp = oauth::refresh(&self.http, &self.endpoints, &client, &refresh).await?;
        if let Some(r) = &resp.refresh_token {
            self.store_refresh_token(&key, r)?;
        }
        let token = AccessToken { token: resp.access_token.clone(), expires_at: now + resp.expires_in * 1000 };
        cache.insert(key, token);
        Ok(resp.access_token)
    }

    /// Drops a cached token after Gmail rejected it, so the next call refreshes.
    pub async fn invalidate(&self, account: &str) {
        self.cache.lock().await.remove(&account.to_lowercase());
    }
}
