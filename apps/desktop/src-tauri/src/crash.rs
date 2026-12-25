//! Crash reports, only for people who said yes. Off until the user agrees (Settings › About
//! Comet, or the one-time question after onboarding), and only in builds made with a Sentry DSN:
//! forks and local builds have none, so they never report anywhere.
//!
//! What a report holds: the error or panic with its stack trace, the Comet version, macOS
//! version and Mac model, and Comet's own diagnostics lines (already scrubbed). Never mail,
//! names, addresses, links, IP addresses or the computer's name.

use std::collections::{HashMap, VecDeque};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use sentry::protocol::{Breadcrumb, Context, Event};

/// The setting that holds the user's answer: "on" or "off". Unset until they answer.
pub const CONSENT_KEY: &str = "diagnostics.crash_reports";

/// Baked in by the release workflow (repository variable `SENTRY_DSN`). A DSN is public by design.
const DSN: Option<&str> = option_env!("SENTRY_DSN");

/// True when this build can send reports at all.
pub fn available() -> bool {
    DSN.is_some_and(|d| !d.is_empty())
}

/// Starts reporting when the user agreed and this build has a DSN. Keep the guard for the life
/// of the app: dropping it flushes and stops the client.
pub fn init(consent: Option<&str>, version: &str) -> Option<sentry::ClientInitGuard> {
    if consent != Some("on") || !available() {
        return None;
    }
    let guard = sentry::init((DSN?, options(version)));
    log::info!("crash_reports active=true");
    Some(guard)
}

/// The client's settings: no personal data, and every event and breadcrumb scrubbed on its way out.
fn options(version: &str) -> sentry::ClientOptions {
    let mut options = sentry::ClientOptions::default();
    options.release = Some(format!("comet@{version}").into());
    options.environment = Some(if cfg!(debug_assertions) { "development" } else { "production" }.into());
    options.send_default_pii = false;
    options.server_name = None;
    options.max_breadcrumbs = NOTES;
    options.attach_stacktrace = true;
    options.before_send = Some(std::sync::Arc::new(|e| Some(scrub_event(with_notes(e)))));
    options.before_breadcrumb = Some(std::sync::Arc::new(|b| Some(scrub_breadcrumb(b))));
    options
}

/// How many diagnostics lines a report carries.
const NOTES: usize = 50;

/// The latest diagnostics lines. Sentry keeps breadcrumbs per thread, but a freeze is reported
/// from another thread than the ones that logged what led to it, so they are kept here instead.
static RECENT: LazyLock<Mutex<VecDeque<Breadcrumb>>> = LazyLock::new(Default::default);

/// Remembers a line written to the diagnostics log, for the next report. It stays in memory:
/// nothing is sent unless reporting is on.
pub fn note(level: log::Level, target: &str, text: &str) {
    let level = match level {
        log::Level::Error => sentry::Level::Error,
        log::Level::Warn => sentry::Level::Warning,
        log::Level::Info => sentry::Level::Info,
        _ => return,
    };
    let line = Breadcrumb { category: Some(target.into()), level, message: Some(text.into()), ..Default::default() };
    let mut recent = RECENT.lock().unwrap_or_else(|e| e.into_inner());
    if recent.len() == NOTES {
        recent.pop_front();
    }
    recent.push_back(line);
}

/// Adds the latest diagnostics lines to a report. Never waits: it also runs during a panic.
fn with_notes(mut e: Event<'static>) -> Event<'static> {
    if let Ok(recent) = RECENT.try_lock() {
        e.breadcrumbs.values.extend(recent.iter().cloned());
    }
    e
}

/// Removes what could point at a person or a Mac, and scrubs every text field.
pub fn scrub_event(mut e: Event<'static>) -> Event<'static> {
    use crate::diag::scrub;
    e.server_name = None;
    e.user = None;
    e.request = None;
    e.extra.clear();
    e.message = e.message.map(|m| scrub(&m));
    if let Some(l) = e.logentry.as_mut() {
        l.message = scrub(&l.message);
        l.params.clear();
    }
    for x in e.exception.values.iter_mut() {
        x.value = x.value.as_deref().map(scrub);
    }
    for b in e.breadcrumbs.values.iter_mut() {
        *b = scrub_breadcrumb(std::mem::take(b));
    }
    if let Some(Context::Device(d)) = e.contexts.get_mut("device") {
        d.name = None;
    }
    // Paths in stack frames and loaded images can hold the home folder's name.
    let frames = e
        .exception
        .values
        .iter_mut()
        .filter_map(|x| x.stacktrace.as_mut())
        .chain(e.stacktrace.as_mut())
        .chain(e.threads.values.iter_mut().filter_map(|t| t.stacktrace.as_mut()))
        .flat_map(|st| st.frames.iter_mut());
    for f in frames {
        f.abs_path = f.abs_path.as_deref().map(scrub);
        f.filename = f.filename.as_deref().map(scrub);
        f.vars.clear();
    }
    for image in e.debug_meta.to_mut().images.iter_mut() {
        match image {
            sentry::protocol::DebugImage::Apple(i) => i.name = scrub(&i.name),
            sentry::protocol::DebugImage::Symbolic(i) => i.name = scrub(&i.name),
            _ => {}
        }
    }
    e
}

fn scrub_breadcrumb(mut b: Breadcrumb) -> Breadcrumb {
    b.message = b.message.map(|m| crate::diag::scrub(&m));
    b.data.clear();
    b
}

/// When each kind of hang was last reported: one per kind every ten minutes is enough to see it.
static LAST: LazyLock<Mutex<HashMap<&'static str, Instant>>> = LazyLock::new(Default::default);

/// Reports a moment Comet stopped responding, as a warning grouped by its kind. A no-op
/// unless reporting is on. `tags` say more about it, such as where in the code it was.
pub fn hang(kind: &'static str, ms: u128, tags: &[(&str, String)]) {
    if sentry::Hub::current().client().is_none() {
        return;
    }
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if last.get(kind).is_some_and(|t| t.elapsed() < Duration::from_secs(600)) {
            return;
        }
        last.insert(kind, Instant::now());
    }
    sentry::with_scope(
        |scope| {
            scope.set_fingerprint(Some(&["hang", kind]));
            scope.set_tag("hang", kind);
            scope.set_tag("ms", ms.to_string());
            for (key, value) in tags {
                scope.set_tag(key, value);
            }
        },
        || sentry::capture_message(&format!("{kind} ({ms} ms)"), sentry::Level::Warning),
    );
}

/// Sends what is queued before the process goes away (`panic = "abort"` gives no second chance).
pub fn flush() {
    if let Some(c) = sentry::Hub::current().client() {
        c.flush(Some(Duration::from_secs(2)));
    }
}

/// Settings › About Comet › "Send a test report": proves reporting works end to end, and that
/// scrubbing does (the address in the message must arrive as `<email>`). Returns false when off.
#[tauri::command(async)]
pub fn crash_test() -> bool {
    if sentry::Hub::current().client().is_none() {
        return false;
    }
    sentry::with_scope(
        |scope| scope.set_tag("test", "true"),
        || sentry::capture_message("Test report from the Rust core for test-user@example.com", sentry::Level::Info),
    );
    flush();
    true
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashReports {
    /// This build can report (it was made with a DSN).
    pub available: bool,
    /// The user's answer: "on", "off", or none yet.
    pub consent: Option<String>,
    /// Reporting is running now. Differs from `consent` until the next launch.
    pub active: bool,
}

#[tauri::command(async)]
pub fn crash_reports_status(state: tauri::State<'_, std::sync::Arc<crate::AppState>>) -> CrashReports {
    CrashReports {
        available: available(),
        consent: state.store().setting(CONSENT_KEY).ok().flatten(),
        active: sentry::Hub::current().client().is_some(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sentry::protocol::{DeviceContext, Exception, LogEntry, User};

    #[test]
    fn a_report_carries_no_person_and_no_mac_name() {
        let mut e = Event {
            server_name: Some("Setas-MacBook-Pro".into()),
            user: Some(User { email: Some("me@x.com".into()), ..Default::default() }),
            message: Some("send failed for rani@kugie.app".into()),
            logentry: Some(LogEntry { message: "open https://x.com/a?b=c".into(), params: vec!["secret".into()] }),
            ..Default::default()
        };
        e.exception.values.push(Exception { value: Some("Gmail said no to ayu@kugie.app".into()), ..Default::default() });
        e.breadcrumbs.values.push(Breadcrumb { message: Some("ipc_slow for bima@x.co".into()), ..Default::default() });
        e.contexts.insert("device".into(), Context::Device(Box::new(DeviceContext { name: Some("Seta's Mac".into()), model: Some("Mac15,3".into()), ..Default::default() })));
        e.extra.insert("draft".into(), "hello".into());
        e.exception.values[0].stacktrace = Some(sentry::protocol::Stacktrace {
            frames: vec![sentry::protocol::Frame { abs_path: Some("/Users/seta/src/x.rs".into()), ..Default::default() }],
            ..Default::default()
        });
        e.debug_meta.to_mut().images.push(sentry::protocol::DebugImage::Symbolic(sentry::protocol::SymbolicDebugImage {
            name: "/Users/seta/Applications/Comet.app/Contents/MacOS/comet".into(),
            arch: None,
            image_addr: 0.into(),
            image_size: 0,
            image_vmaddr: 0.into(),
            id: Default::default(),
            code_id: None,
            debug_file: None,
        }));

        let e = scrub_event(e);
        let json = serde_json::to_string(&e).unwrap();
        for leak in ["Setas-MacBook", "me@x.com", "rani@", "ayu@", "bima@", "b=c", "secret", "Seta's Mac", "hello", "/Users/seta"] {
            assert!(!json.contains(leak), "{leak} leaked: {json}");
        }
        assert!(json.contains("Mac15,3"), "the model stays: it helps reproduce");
    }

    /// End to end through a real client: what would reach Sentry after `before_send`.
    #[test]
    fn what_actually_goes_out_is_scrubbed() {
        let events = sentry::test::with_captured_events_options(
            || {
                sentry::add_breadcrumb(Breadcrumb { message: Some("ipc_slow for ayu@kugie.app".into()), ..Default::default() });
                let err = std::io::Error::other("send to rani@kugie.app failed: \"Subject: Payroll Q4\" at https://mail.google.com/x?y=1");
                sentry::capture_error(&err);
                // Logged on another thread, as what leads up to a freeze usually is.
                std::thread::spawn(|| note(log::Level::Warn, "core", "sync_failed for bima@kugie.app")).join().unwrap();
                hang("main_thread_hang", 2400, &[("at", "src/sync.rs:12".into())]);
            },
            options("0.1.2"),
        );
        let json = serde_json::to_string(&events).unwrap();
        for leak in ["ayu@", "rani@", "bima@", "Payroll", "?y=1", "/x"] {
            assert!(!json.contains(leak), "{leak} leaked: {json}");
        }
        assert!(json.contains("<email>"), "{json}");
        assert!(json.contains("main_thread_hang"), "hang reported: {json}");
        let hang = events.iter().find(|e| e.tags.contains_key("hang")).unwrap();
        assert_eq!(hang.tags["at"], "src/sync.rs:12");
        assert!(hang.breadcrumbs.values.iter().any(|b| b.message.as_deref() == Some("sync_failed for <email>")), "{json}");
        assert!(events.iter().all(|e| e.server_name.is_none() && e.user.is_none()));
    }

    #[test]
    fn no_consent_or_no_dsn_means_no_client() {
        assert!(init(None, "0.1.0").is_none());
        assert!(init(Some("off"), "0.1.0").is_none());
    }
}
