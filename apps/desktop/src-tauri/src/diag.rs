//! Local diagnostics: a log file on this Mac, watchdogs that notice when Comet stops
//! responding, and a report the user can read before sharing it.
//!
//! Privacy rule: nothing about mail goes in the log. Every line, from Rust and from the
//! webview, passes through [`scrub`] on its way to the file, which masks email addresses and
//! cuts URLs down to their host. Log calls themselves stick to event names, commands,
//! durations, counts and error kinds; never subjects, bodies or names.

use regex::Regex;
use std::sync::LazyLock;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime};

/// The log file's name, without `.log`. It lives in `~/Library/Logs/app.kugie.comet/`.
const LOG_FILE: &str = "comet";
/// A lock held or waited on longer than this is logged with where it was taken.
pub const SLOW_LOCK: Duration = Duration::from_millis(500);
/// The main thread must run a no-op within this long, or the window is frozen.
const MAIN_THREAD_DEADLINE: Duration = Duration::from_secs(2);

static EMAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+").unwrap());
static URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?i)\b(https?|wss?)://([^\s/?#"'<>]+)[^\s"'<>]*"#).unwrap());
static HOME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(/Users|/home)/[^/\s:]+").unwrap());
static IPV4: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(?:\d{1,3}\.){3}\d{1,3}\b").unwrap());
static QUOTED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""[^"\n]*"|`[^`\n]*`|'[^'\n]{25,}'"#).unwrap());
static PHONE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\+\d[\d\s\-]{7,}\d").unwrap());
static DIGITS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b\d{6,}\b").unwrap());

/// CPU time this thread has used so far.
pub fn thread_cpu() -> Duration {
    let mut t = libc::timespec { tv_sec: 0, tv_nsec: 0 };
    // SAFETY: `t` is a valid timespec for the call to fill in.
    if unsafe { libc::clock_gettime(libc::CLOCK_THREAD_CPUTIME_ID, &mut t) } != 0 {
        return Duration::ZERO;
    }
    Duration::new(t.tv_sec as u64, t.tv_nsec as u32)
}

/// Masks what could identify a person or carry their data. The same rule runs on the log file
/// and on crash reports (and in `src/lib/scrub.ts` for the UI):
/// - email addresses become `<email>`;
/// - a URL keeps only its scheme and host (paths and queries carry ids and tracking tokens);
/// - a home folder becomes `/Users/<user>`;
/// - IP addresses become `<ip>`, phone numbers `<phone>`, runs of 6+ digits `<number>`;
/// - quoted text becomes `"…"`: error messages quote the data they choked on (a JSON snippet,
///   a header value), and that data can be mail. Short single-quoted names (`'id'`) stay.
pub fn scrub(line: &str) -> String {
    let s = URL.replace_all(line, |c: &regex::Captures| {
        let host = c[2].rsplit('@').next().unwrap_or("");
        let rest = &c[0][c[1].len() + 3 + c[2].len()..];
        format!("{}://{}{}", &c[1], host, if rest.is_empty() { "" } else { "/…" })
    });
    let s = EMAIL.replace_all(&s, "<email>");
    let s = HOME.replace_all(&s, "$1/<user>");
    let s = IPV4.replace_all(&s, "<ip>");
    let s = QUOTED.replace_all(&s, |c: &regex::Captures| {
        let q = &c[0][..1];
        format!("{q}…{q}")
    });
    let s = PHONE.replace_all(&s, "<phone>");
    DIGITS.replace_all(&s, "<number>").into_owned()
}

/// The log plugin: one rotating file (5 × 1 MB), every line scrubbed. Comet's own crates log
/// at info in release builds and debug in development; everything else only from warn up.
pub fn log_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use log::LevelFilter;
    use tauri_plugin_log::{RotationStrategy, Target, TargetKind};
    let ours = if cfg!(debug_assertions) { LevelFilter::Debug } else { LevelFilter::Info };
    let mut targets = vec![Target::new(TargetKind::LogDir { file_name: Some(LOG_FILE.into()) })];
    if cfg!(debug_assertions) {
        targets.push(Target::new(TargetKind::Stderr));
    }
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .targets(targets)
        .max_file_size(1_000_000)
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .level(LevelFilter::Warn)
        .level_for("comet_lib", ours)
        .level_for("comet_gmail", ours)
        .level_for("comet_store", ours)
        .level_for("comet_ai", ours)
        .level_for(tauri_plugin_log::WEBVIEW_TARGET, ours)
        .format(|out, message, record| {
            let target = if record.target().starts_with(tauri_plugin_log::WEBVIEW_TARGET) { "ui" } else { "core" };
            let text = scrub(&message.to_string());
            crate::crash::note(record.level(), target, &text);
            out.finish(format_args!(
                "{} {:<5} {} {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                record.level(),
                target,
                text
            ))
        })
        .build()
}

/// Logs a panic, where it happened, before `panic = "abort"` ends the process.
pub fn install_panic_hook() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let what = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_default();
        log::error!("panic at={at} message={what}");
        log::logger().flush();
        // Sentry's own hook has recorded the panic already (it runs first); send it before the abort.
        crate::crash::flush();
        default(info);
    }));
}

/// Watches the main thread from a plain OS thread: every couple of seconds it asks the main
/// thread to run a no-op, and logs how long the window was frozen when it misses the deadline.
/// Start it once the app is ready: setup runs on the main thread, and an upgrade of the local
/// database there is a slow launch, not a freeze.
pub fn watch_main_thread<R: Runtime>(app: AppHandle<R>) {
    std::thread::Builder::new()
        .name("comet-watchdog".into())
        .spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(2));
                let (tx, rx) = mpsc::channel();
                let asked = Instant::now();
                let ping = move || {
                    let _ = tx.send(());
                };
                if app.run_on_main_thread(ping).is_err() {
                    return; // The app is shutting down.
                }
                if rx.recv_timeout(MAIN_THREAD_DEADLINE).is_ok() {
                    continue;
                }
                // Frozen: wait for it to come back so the line says for how long.
                let back = rx.recv().is_ok();
                let ms = asked.elapsed().as_millis();
                log::warn!("main_thread_hang ms={ms} recovered={back}");
                crate::crash::hang("main_thread_hang", ms, &[]);
            }
        })
        .expect("watchdog thread");
}

/// The UI's heartbeat. It answers at once; the UI measures the round trip.
#[tauri::command]
pub async fn diag_ping() {}

/// What "Copy diagnostics" gives the user to read and share: versions, a few counts and the
/// end of the log. Already scrubbed, since it comes from the log file.
#[tauri::command(async)]
pub fn diag_report(app: AppHandle, state: tauri::State<'_, std::sync::Arc<crate::AppState>>) -> String {
    let version = app.package_info().version.to_string();
    let macos = std::process::Command::new("sw_vers")
        .arg("-productVersion")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| "unknown".into());
    let accounts = state.store().accounts().map(|a| a.len()).unwrap_or(0);
    let ai = if crate::ai::settings(&state).enabled { "on" } else { "off" };
    let tail = app
        .path()
        .app_log_dir()
        .ok()
        .and_then(|d| std::fs::read_to_string(d.join(format!("{LOG_FILE}.log"))).ok())
        .map(|s| last_lines(&s, 300))
        .unwrap_or_else(|| "(no log yet)".into());
    format!(
        "Comet {version}\nmacOS {macos} ({arch})\nAccounts: {accounts}\nAI: {ai}\n\n--- Last log lines ---\n{tail}",
        arch = std::env::consts::ARCH,
    )
}

fn last_lines(s: &str, n: usize) -> String {
    let lines: Vec<&str> = s.lines().collect();
    lines[lines.len().saturating_sub(n)..].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrub_masks_addresses_and_cuts_urls_to_their_host() {
        let line = "sync failed for ayu.pratiwi+news@kugie.app: GET https://gmail.googleapis.com/gmail/v1/users/me/messages/18c?format=raw (subject not logged)";
        let out = scrub(line);
        assert!(!out.contains("ayu"), "{out}");
        assert!(!out.contains("18c"), "{out}");
        assert_eq!(out, "sync failed for <email>: GET https://gmail.googleapis.com/… (subject not logged)");
    }

    #[test]
    fn scrub_handles_credentials_in_urls_and_bare_hosts() {
        assert_eq!(scrub("open http://user:pw@example.com/x"), "open http://example.com/…");
        assert_eq!(scrub("open https://example.com"), "open https://example.com");
        assert_eq!(scrub("mailto:rani@x.co"), "mailto:<email>");
    }

    #[test]
    fn scrub_masks_quoted_data_paths_ips_and_numbers() {
        assert_eq!(scrub(r#"parse failed: Unexpected token, "Hello Ayu, lunch?" is not valid"#), r#"parse failed: Unexpected token, "…" is not valid"#);
        assert_eq!(scrub("Err(Other(\"Subject: Payroll Q4\"))"), "Err(Other(\"…\"))");
        assert_eq!(scrub("reading 'id'"), "reading 'id'");
        assert_eq!(scrub("'a long single-quoted subject line here'"), "'…'");
        assert_eq!(scrub("at /Users/seta/Applications/Comet.app/x"), "at /Users/<user>/Applications/Comet.app/x");
        assert_eq!(scrub("peer 192.168.1.20 refused"), "peer <ip> refused");
        assert_eq!(scrub("call +62 812-3456-7890 now"), "call <phone> now");
        assert_eq!(scrub("card 4111111111111111"), "card <number>");
        assert_eq!(scrub("Comet 0.1.2 on macOS 15.2.1"), "Comet 0.1.2 on macOS 15.2.1");
    }

    #[test]
    fn scrub_leaves_ordinary_lines_alone() {
        let line = "ipc_slow cmd=threads_act ms=3200 kind=offline";
        assert_eq!(scrub(line), line);
    }

    #[test]
    fn last_lines_keeps_the_end() {
        assert_eq!(last_lines("a\nb\nc", 2), "b\nc");
        assert_eq!(last_lines("a", 5), "a");
    }
}
