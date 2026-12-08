//! Gmail for Comet: bring-your-own OAuth client, an authenticated Gmail REST client, and the
//! MIME parser that turns Gmail's raw messages into `comet_store::Message`.

pub mod api;
pub mod auth;
pub mod mime;
pub mod oauth;
pub mod secrets;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    OAuth(String),
    /// Google no longer accepts the refresh token: the user revoked access or removed the client.
    #[error("Access to this account was revoked. Reconnect it in Settings › Accounts.")]
    Revoked,
    #[error("No OAuth client is set up yet")]
    NoClient,
    #[error("This account isn't connected")]
    NotConnected,
    #[error("Gmail returned {status}: {message}")]
    Api { status: u16, message: String },
    /// Gmail's per-user quota ran out (a 429, or a 403 saying "Quota exceeded"). It refills
    /// within a minute.
    #[error("Gmail asked Comet to slow down. Syncing picks up again in a minute.")]
    RateLimited,
    #[error("Gmail history is too old; a full resync is needed")]
    HistoryExpired,
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Store(#[from] comet_store::Error),
    #[error("{0}")]
    Other(String),
}

impl Error {
    /// True when retrying later may succeed (network down, rate limits, server errors).
    pub fn is_transient(&self) -> bool {
        match self {
            Error::Http(e) => e.is_timeout() || e.is_connect() || e.is_request(),
            Error::Api { status, .. } => *status == 429 || *status >= 500,
            Error::RateLimited => true,
            Error::Io(_) => true,
            _ => false,
        }
    }
}

pub type Result<T> = std::result::Result<T, Error>;
