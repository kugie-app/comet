mod accounts;
mod error;
mod mail;
mod reader;
mod sort;
mod state;
mod sync;
mod unsubscribe;

use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager};

pub use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let state = Arc::new(AppState::new(&dir.join("comet.db"))?);
            let handle = app.handle().clone();
            let emit: sync::Emit = Arc::new(move |event, payload| {
                let _ = handle.emit(event, payload);
            });
            let sync = Arc::new(sync::Syncer::new(state.clone(), emit));
            app.manage(state);
            app.manage(sync.clone());
            // Background sync: once at launch, then every 60 seconds. The UI also asks on focus.
            tauri::async_runtime::spawn(async move {
                loop {
                    sync.sync_all().await;
                    tokio::time::sleep(Duration::from_secs(60)).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            accounts::oauth_client_status,
            accounts::oauth_client_set,
            accounts::accounts_list,
            accounts::account_connect,
            accounts::account_disconnect,
            accounts::account_rename,
            mail::threads_list,
            mail::thread_get,
            mail::threads_act,
            mail::sync_now,
            mail::cache_stats,
            mail::sender_move,
            mail::sender_unsubscribe,
            reader::message_inline_images,
            reader::attachment_open,
            reader::images_allow_sender,
            reader::images_allowed,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod sync_tests;
