mod accounts;
mod ai;
mod compose;
mod error;
mod mail;
mod reader;
mod remind;
mod search;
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
            app.manage(Arc::new(compose::Staging::default()));
            app.manage(Arc::new(accounts::Connecting::default()));
            let outbox = Arc::new(compose::Outbox::new(sync.clone()));
            app.manage(outbox.clone());
            // The outbox sends due mail now, so anything due while Comet was closed goes at launch.
            tauri::async_runtime::spawn(outbox.run());
            tauri::async_runtime::spawn(remind::run(sync.clone()));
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
            accounts::account_connect_cancel,
            accounts::account_disconnect_preview,
            accounts::account_set_color,
            accounts::account_make_default,
            accounts::account_stats,
            accounts::account_resync,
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
            compose::contacts_search,
            compose::compose_attach,
            compose::compose_attach_path,
            compose::compose_detach,
            compose::draft_save,
            compose::draft_discard,
            compose::send_queue,
            compose::send_cancel,
            compose::outbox_list,
            compose::setting_get,
            compose::setting_set,
            search::search_local,
            search::search_gmail,
            remind::thread_remind,
            remind::thread_remind_cancel,
            remind::reminders_list,
            ai::ai_settings,
            ai::ai_update,
            ai::ai_set_key,
            ai::ai_remove_key,
            ai::ai_sort_now,
            ai::ai_write,
            ai::ai_summary,
            ai::ai_usage,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod sync_tests;
#[cfg(test)]
mod ai_tests;
