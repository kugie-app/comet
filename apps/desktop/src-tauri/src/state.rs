use comet_gmail::api::Gmail;
use comet_gmail::auth::Auth;
use comet_gmail::oauth::Endpoints;
use comet_gmail::secrets::{Keychain, Secrets};
use comet_store::Store;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

/// Shared app state. The store is behind a std Mutex: every query is short and synchronous,
/// and no lock is ever held across an await.
pub struct AppState {
    store: Mutex<Store>,
    pub auth: Arc<Auth>,
    pub gmail: Gmail,
    /// Shared HTTP client for the AI provider.
    pub http: reqwest::Client,
    /// One AI sorting run at a time.
    pub sorting: tokio::sync::Mutex<()>,
}

impl AppState {
    pub fn new(db: &Path) -> Result<Self, String> {
        let store = Store::open(db).map_err(|e| e.to_string())?;
        let secrets: Arc<dyn Secrets> = Arc::new(Keychain::new());
        Ok(Self::with(store, secrets, Endpoints::default(), None))
    }

    pub fn with(store: Store, secrets: Arc<dyn Secrets>, endpoints: Endpoints, gmail_base: Option<String>) -> Self {
        let http = reqwest::Client::builder()
            .user_agent("Comet (open-source mail client)")
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("http client");
        let auth = Arc::new(Auth::new(http.clone(), endpoints, secrets));
        let gmail = match gmail_base {
            Some(base) => Gmail::with_base(auth.clone(), base),
            None => Gmail::new(auth.clone()),
        };
        AppState { store: Mutex::new(store), auth, gmail, http, sorting: tokio::sync::Mutex::new(()) }
    }

    pub fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }
}
