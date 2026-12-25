use comet_gmail::api::Gmail;
use comet_gmail::auth::Auth;
use comet_gmail::oauth::Endpoints;
use comet_gmail::secrets::{Keychain, Secrets};
use comet_store::Store;
use std::ops::{Deref, DerefMut};
use std::panic::Location;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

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
        StoreGuard { guard: Some(guard), at, since: Instant::now(), cpu: crate::diag::thread_cpu() }
    }
}

/// A locked store that notes where it was taken and for how long it is held.
pub struct StoreGuard<'a> {
    /// Always `Some` until dropped: taken out in `drop` so the lock is released before a slow
    /// hold is logged or reported, which would otherwise make the hold longer still.
    guard: Option<MutexGuard<'a, Store>>,
    at: &'static Location<'static>,
    since: Instant,
    /// This thread's CPU time when the lock was taken. The guard can't change threads.
    cpu: Duration,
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
        let cpu = crate::diag::thread_cpu().saturating_sub(self.cpu);
        drop(self.guard.take());
        if held > crate::diag::SLOW_LOCK {
            log::warn!("store_lock_held ms={} cpu_ms={} at={}:{}", held.as_millis(), cpu.as_millis(), self.at.file(), self.at.line());
        }
        // Long enough to freeze the window: worth a crash report, if the user agreed to them.
        if held > crate::diag::SLOW_LOCK * 4 {
            let at = format!("{}:{}", self.at.file(), self.at.line());
            crate::crash::hang(lock_hang_kind(held, cpu), held.as_millis(), &[("at", at), ("cpu_ms", cpu.as_millis().to_string())]);
        }
    }
}

/// Tells slow work from a starved Mac. A lock held long with next to no CPU spent was waiting for
/// the disk, for memory to be paged in or for a turn to run, whatever the query was.
fn lock_hang_kind(held: Duration, cpu: Duration) -> &'static str {
    if cpu * 10 < held { "store_lock_stalled" } else { "store_lock_held" }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lock_held_without_working_is_a_stall() {
        let ms = Duration::from_millis;
        assert_eq!(lock_hang_kind(ms(5004), ms(12)), "store_lock_stalled");
        assert_eq!(lock_hang_kind(ms(4700), ms(4100)), "store_lock_held");
        assert_eq!(lock_hang_kind(ms(4000), ms(900)), "store_lock_held");
    }

    #[test]
    fn thread_cpu_counts_work_and_not_sleep() {
        let start = crate::diag::thread_cpu();
        std::thread::sleep(Duration::from_millis(100));
        assert!(crate::diag::thread_cpu() - start < Duration::from_millis(50));
        let t = Instant::now();
        while t.elapsed() < Duration::from_millis(200) {
            std::hint::black_box(0u64);
        }
        assert!(crate::diag::thread_cpu() > start);
    }
}
