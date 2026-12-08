//! Secrets live in the macOS Keychain, never in the database or in JS.

use std::collections::HashMap;
use std::sync::Mutex;

pub const SERVICE: &str = "app.kugie.comet";

pub trait Secrets: Send + Sync {
    fn get(&self, key: &str) -> Option<String>;
    fn set(&self, key: &str, value: &str) -> Result<(), String>;
    fn delete(&self, key: &str) -> Result<(), String>;
}

/// The macOS Keychain (or the platform's secret store elsewhere).
pub struct Keychain;

impl Secrets for Keychain {
    fn get(&self, key: &str) -> Option<String> {
        keyring::Entry::new(SERVICE, key).ok()?.get_password().ok()
    }
    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        keyring::Entry::new(SERVICE, key)
            .and_then(|e| e.set_password(value))
            .map_err(|e| explain(&e.to_string()))
    }
    fn delete(&self, key: &str) -> Result<(), String> {
        match keyring::Entry::new(SERVICE, key).and_then(|e| e.delete_credential()) {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(explain(&e.to_string())),
        }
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
    #[test]
    fn a_blocked_keychain_says_what_to_do() {
        assert!(super::explain("Platform failure: User interaction is not allowed.").starts_with("macOS won't let Comet"));
        assert!(super::explain("boom").contains("boom"));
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
