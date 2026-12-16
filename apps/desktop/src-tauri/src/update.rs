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
#[tauri::command]
pub fn app_restart(app: AppHandle) {
    app.restart();
}
