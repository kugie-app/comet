//! Auto-update from GitHub Releases. Release builds check 30 seconds after launch and every six
//! hours, download and install a newer signed version in the background, then tell the window so
//! it can offer a restart. Debug builds never check.

use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReady {
    pub version: String,
}

pub async fn run(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tokio::time::sleep(Duration::from_secs(30)).await;
    loop {
        match install_newer(&app).await {
            Ok(Some(version)) => {
                // The new version is on disk; it takes over at the next launch or restart.
                let _ = app.emit("update-ready", UpdateReady { version });
                return;
            }
            Ok(None) => {}
            Err(e) => log::warn!("update_check_failed error={e}"),
        }
        tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
    }
}

async fn install_newer(app: &AppHandle) -> Result<Option<String>, String> {
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let version = update.version.clone();
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    Ok(Some(version))
}

/// Relaunches Comet into the version that was just installed.
///
/// On macOS, Tauri's own restart runs `open -n` while this process is still alive. `-n` forces a
/// second instance, so the Dock shows a second Comet tile next to the pinned one, and the pinned
/// one goes dark when this process quits. Instead, a detached shell waits for this process to be
/// gone and then opens the bundle the normal way: one instance, in the Dock tile it always uses,
/// brought to the front.
#[tauri::command]
pub fn app_restart(app: AppHandle) {
    #[cfg(target_os = "macos")]
    match relaunch_when_gone() {
        Ok(()) => {
            log::info!("restart");
            app.exit(0);
            return;
        }
        Err(e) => log::warn!("restart_helper_failed error={e}"),
    }
    app.restart();
}

/// Starts a shell, outside this process's group, that opens Comet once this process has exited.
/// It gives up waiting after 20 seconds and opens anyway, which then just brings this one forward.
#[cfg(target_os = "macos")]
fn relaunch_when_gone() -> Result<(), String> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    // …/Comet.app/Contents/MacOS/comet → …/Comet.app
    let bundle = exe
        .ancestors()
        .nth(3)
        .filter(|b| b.extension().is_some_and(|x| x == "app"))
        .ok_or_else(|| format!("not in an app bundle: {}", exe.display()))?;
    Command::new("/bin/sh")
        .arg("-c")
        .arg(r#"i=0; while /bin/kill -0 "$0" 2>/dev/null && [ $i -lt 200 ]; do /bin/sleep 0.1; i=$((i+1)); done; exec /usr/bin/open "$1""#)
        .arg(std::process::id().to_string())
        .arg(bundle)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
