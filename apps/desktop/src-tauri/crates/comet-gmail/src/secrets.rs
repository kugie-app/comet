//! Secrets live in the macOS Keychain, never in the database or in JS.

use std::collections::HashMap;
use std::sync::Mutex;

pub const SERVICE: &str = "app.kugie.comet";

pub trait Secrets: Send + Sync {
    fn get(&self, key: &str) -> Option<String>;
    fn set(&self, key: &str, value: &str) -> Result<(), String>;
    fn delete(&self, key: &str) -> Result<(), String>;
}

/// One raw item store: the login Keychain in the app, a counting map in tests.
pub trait RawStore: Send + Sync {
    /// `Ok(None)` when the item doesn't exist; `Err` when the store couldn't be read (locked, denied).
    fn read(&self, item: &str) -> Result<Option<String>, String>;
    fn write(&self, item: &str, value: &str) -> Result<(), String>;
    fn remove(&self, item: &str) -> Result<(), String>;
}

/// The platform secret store through the `keyring` crate.
pub struct KeyringStore;

impl RawStore for KeyringStore {
    fn read(&self, item: &str) -> Result<Option<String>, String> {
        match keyring::Entry::new(SERVICE, item).and_then(|e| e.get_password()) {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(explain(&e.to_string())),
        }
    }
    fn write(&self, item: &str, value: &str) -> Result<(), String> {
        keyring::Entry::new(SERVICE, item)
            .and_then(|e| e.set_password(value))
            .map_err(|e| explain(&e.to_string()))
    }
    fn remove(&self, item: &str) -> Result<(), String> {
        match keyring::Entry::new(SERVICE, item).and_then(|e| e.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(explain(&e.to_string())),
        }
    }
}

/// The Keychain item that holds every secret, as one JSON object.
pub const VAULT_ITEM: &str = "vault";

/// All of Comet's secrets in a single Keychain item, read once per launch and kept in memory.
///
/// macOS asks for the Keychain password per item and per read whenever the app's signature
/// changes, so one item read once means at most one prompt per launch instead of one per token
/// refresh. Secrets saved by older builds as separate items are moved into the vault the first
/// time they're asked for.
pub struct Vault<S: RawStore> {
    store: S,
    state: Mutex<VaultState>,
}

#[derive(Default)]
struct VaultState {
    /// `None` until the vault item has been read successfully.
    map: Option<HashMap<String, String>>,
    /// Keys already looked up as separate legacy items, so a miss doesn't hit the Keychain again.
    checked_legacy: std::collections::HashSet<String>,
}

/// The macOS Keychain, as one cached vault item.
pub type Keychain = Vault<KeyringStore>;

impl Keychain {
    pub fn new() -> Self {
        Vault::with_store(KeyringStore)
    }
}

impl Default for Keychain {
    fn default() -> Self {
        Self::new()
    }
}

impl<S: RawStore> Vault<S> {
    pub fn with_store(store: S) -> Self {
        Vault { store, state: Mutex::new(VaultState::default()) }
    }

    /// Reads the vault item into memory if it isn't there yet. A failed read is not cached, so a
    /// locked Keychain is retried next time and never mistaken for an empty one.
    fn load<'a>(&self, state: &'a mut VaultState) -> Result<&'a mut HashMap<String, String>, String> {
        if state.map.is_none() {
            let map = match self.store.read(VAULT_ITEM)? {
                Some(json) => serde_json::from_str(&json).map_err(|e| format!("Comet's Keychain item is damaged: {e}"))?,
                None => HashMap::new(),
            };
            state.map = Some(map);
        }
        Ok(state.map.as_mut().expect("loaded above"))
    }

    fn save(&self, map: &HashMap<String, String>) -> Result<(), String> {
        let json = serde_json::to_string(map).map_err(|e| e.to_string())?;
        self.store.write(VAULT_ITEM, &json)
    }
}

impl<S: RawStore> Secrets for Vault<S> {
    fn get(&self, key: &str) -> Option<String> {
        let mut state = self.state.lock().unwrap();
        let state = &mut *state;
        let map = self.load(state).ok()?;
        if let Some(v) = map.get(key) {
            return Some(v.clone());
        }
        if !state.checked_legacy.insert(key.to_string()) {
            return None;
        }
        // An older build kept this secret as its own item: move it into the vault.
        let value = self.store.read(key).ok()??;
        let map = state.map.as_mut().expect("loaded above");
        map.insert(key.to_string(), value.clone());
        if self.save(map).is_ok() {
            let _ = self.store.remove(key);
        }
        Some(value)
    }

    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        let mut state = self.state.lock().unwrap();
        let map = self.load(&mut state)?;
        let previous = map.insert(key.to_string(), value.to_string());
        if let Err(e) = self.save(map) {
            match previous {
                Some(p) => map.insert(key.to_string(), p),
                None => map.remove(key),
            };
            return Err(e);
        }
        state.checked_legacy.insert(key.to_string());
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        let mut state = self.state.lock().unwrap();
        let map = self.load(&mut state)?;
        if let Some(previous) = map.remove(key) {
            if let Err(e) = self.save(map) {
                map.insert(key.to_string(), previous);
                return Err(e);
            }
        }
        state.checked_legacy.insert(key.to_string());
        // Also clear a copy an older build may have left as its own item.
        self.store.remove(key)
    }
}

/// Turns the Keychain's own wording into something a person can act on.
pub fn explain(error: &str) -> String {
    if error.contains("User interaction is not allowed") {
        // errSecInteractionNotAllowed: a locked login keychain, or a process started outside the
        // logged-in GUI session (over SSH, or from a background agent's shell).
        "macOS won't let Comet use your Keychain right now. Unlock your Mac and open Comet from Finder or a Terminal window, then try again."
            .into()
    } else {
        format!("Couldn't save to your Keychain: {error}")
    }
}

/// In-memory secrets for tests and the browser fixture mode.
#[derive(Default)]
pub struct MemorySecrets(Mutex<HashMap<String, String>>);

impl Secrets for MemorySecrets {
    fn get(&self, key: &str) -> Option<String> {
        self.0.lock().unwrap().get(key).cloned()
    }
    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), String> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_blocked_keychain_says_what_to_do() {
        assert!(super::explain("Platform failure: User interaction is not allowed.").starts_with("macOS won't let Comet"));
        assert!(super::explain("boom").contains("boom"));
    }

    /// A fake Keychain that counts reads and can be locked.
    #[derive(Default)]
    struct Fake {
        items: Mutex<HashMap<String, String>>,
        reads: Mutex<usize>,
        locked: Mutex<bool>,
    }

    impl RawStore for &Fake {
        fn read(&self, item: &str) -> Result<Option<String>, String> {
            *self.reads.lock().unwrap() += 1;
            if *self.locked.lock().unwrap() {
                return Err("locked".into());
            }
            Ok(self.items.lock().unwrap().get(item).cloned())
        }
        fn write(&self, item: &str, value: &str) -> Result<(), String> {
            if *self.locked.lock().unwrap() {
                return Err("locked".into());
            }
            self.items.lock().unwrap().insert(item.into(), value.into());
            Ok(())
        }
        fn remove(&self, item: &str) -> Result<(), String> {
            self.items.lock().unwrap().remove(item);
            Ok(())
        }
    }

    #[test]
    fn reads_the_keychain_once_however_often_a_secret_is_asked_for() {
        let fake = Fake::default();
        let vault = Vault::with_store(&fake);
        vault.set("refresh-token:a@x.example", "r1").unwrap();
        vault.set(ai_key(), "k1").unwrap();
        for _ in 0..50 {
            assert_eq!(vault.get("refresh-token:a@x.example").as_deref(), Some("r1"));
            assert_eq!(vault.get(ai_key()).as_deref(), Some("k1"));
        }
        assert_eq!(*fake.reads.lock().unwrap(), 1, "only the first load reads the Keychain");
        assert_eq!(fake.items.lock().unwrap().len(), 1, "everything lives in one item");

        // A new launch sees what the last one saved.
        let again = Vault::with_store(&fake);
        assert_eq!(again.get(ai_key()).as_deref(), Some("k1"));
    }

    #[test]
    fn a_missing_secret_is_looked_up_once() {
        let fake = Fake::default();
        let vault = Vault::with_store(&fake);
        for _ in 0..10 {
            assert_eq!(vault.get("refresh-token:none@x.example"), None);
        }
        assert_eq!(*fake.reads.lock().unwrap(), 2, "the vault, then the legacy item, once each");
    }

    #[test]
    fn moves_secrets_saved_as_separate_items_into_the_vault() {
        let fake = Fake::default();
        fake.items.lock().unwrap().insert(client_key().into(), "{\"id\":\"c\"}".into());
        let vault = Vault::with_store(&fake);
        assert_eq!(vault.get(client_key()).as_deref(), Some("{\"id\":\"c\"}"));
        let items = fake.items.lock().unwrap();
        assert!(!items.contains_key(client_key()), "the old item is removed once it's in the vault");
        assert!(items[VAULT_ITEM].contains("oauth-client"));
    }

    #[test]
    fn a_locked_keychain_is_never_mistaken_for_an_empty_one() {
        let fake = Fake::default();
        Vault::with_store(&fake).set(ai_key(), "k1").unwrap();

        let vault = Vault::with_store(&fake);
        *fake.locked.lock().unwrap() = true;
        assert_eq!(vault.get(ai_key()), None);
        assert!(vault.set("refresh-token:b@x.example", "r2").is_err(), "no write over a vault we couldn't read");

        *fake.locked.lock().unwrap() = false;
        assert_eq!(vault.get(ai_key()).as_deref(), Some("k1"), "unlocking brings the secrets back");
    }

    #[test]
    fn delete_removes_the_secret_and_any_old_copy() {
        let fake = Fake::default();
        fake.items.lock().unwrap().insert(token_key("a@x.example"), "old".into());
        let vault = Vault::with_store(&fake);
        vault.set(&token_key("a@x.example"), "new").unwrap();
        vault.delete(&token_key("a@x.example")).unwrap();
        assert_eq!(vault.get(&token_key("a@x.example")), None);
        assert!(!fake.items.lock().unwrap().contains_key(&token_key("a@x.example")));
    }
}

pub fn client_key() -> &'static str {
    "oauth-client"
}

pub fn token_key(account: &str) -> String {
    format!("refresh-token:{}", account.to_lowercase())
}

pub fn ai_key() -> &'static str {
    "ai-key"
}
