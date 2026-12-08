use serde::Serialize;

/// Errors cross the IPC boundary as { kind, message } so the UI can branch on `kind`.
#[derive(Debug, Serialize)]
pub struct CmdError {
    pub kind: &'static str,
    pub message: String,
}

impl From<comet_gmail::Error> for CmdError {
    fn from(e: comet_gmail::Error) -> Self {
        use comet_gmail::Error as E;
        let kind = match &e {
            E::Revoked => "revoked",
            E::NoClient => "no_client",
            E::NotConnected => "not_connected",
            E::OAuth(_) => "oauth",
            E::RateLimited => "rate_limited",
            e if e.is_transient() => "offline",
            _ => "error",
        };
        CmdError { kind, message: e.to_string() }
    }
}

impl From<comet_store::Error> for CmdError {
    fn from(e: comet_store::Error) -> Self {
        CmdError { kind: "store", message: e.to_string() }
    }
}

impl CmdError {
    pub fn invalid(message: impl Into<String>) -> Self {
        CmdError { kind: "invalid", message: message.into() }
    }
}

pub type CmdResult<T> = Result<T, CmdError>;
