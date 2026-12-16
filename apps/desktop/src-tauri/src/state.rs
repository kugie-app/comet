use comet_gmail::api::Gmail;
use comet_gmail::auth::Auth;
use comet_gmail::oauth::Endpoints;
use comet_gmail::secrets::{Keychain, Secrets};
use comet_store::Store;
use std::ops::{Deref, DerefMut};
use std::panic::Location;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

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

    /// The store, locked. A lock waited on or held longer than [`crate::diag::SLOW_LOCK`] is
    /// logged with the caller's file and line, since a long hold is what freezes the UI.
    #[track_caller]
    pub fn store(&self) -> StoreGuard<'_> {
        let at = Location::caller();
        let asked = Instant::now();
        let guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let waited = asked.elapsed();
        if waited > crate::diag::SLOW_LOCK {
            log::warn!("store_lock_wait ms={} at={}:{}", waited.as_millis(), at.file(), at.line());
        }
        StoreGuard { guard: Some(guard), at, since: Instant::now() }
    }
}

/// A locked store that notes where it was taken and for how long it is held.
pub struct StoreGuard<'a> {
    /// Always `Some` until dropped: taken out in `drop` so the lock is released before a slow
    /// hold is logged or reported, which would otherwise make the hold longer still.
    guard: Option<MutexGuard<'a, Store>>,
    at: &'static Location<'static>,
    since: Instant,
}

impl Deref for StoreGuard<'_> {
    type Target = Store;
    fn deref(&self) -> &Store {
        self.guard.as_ref().expect("held until dropped")
    }
}

impl DerefMut for StoreGuard<'_> {
    fn deref_mut(&mut self) -> &mut Store {
        self.guard.as_mut().expect("held until dropped")
    }
}

impl Drop for StoreGuard<'_> {
    fn drop(&mut self) {
        let held = self.since.elapsed();
        drop(self.guard.take());
        if held > crate::diag::SLOW_LOCK {
            log::warn!("store_lock_held ms={} at={}:{}", held.as_millis(), self.at.file(), self.at.line());
        }
        // Long enough to freeze the window: worth a crash report, if the user agreed to them.
        if held > crate::diag::SLOW_LOCK * 4 {
            crate::crash::hang("store_lock_held", held.as_millis(), Some(format!("{}:{}", self.at.file(), self.at.line())));
        }
    }
}
