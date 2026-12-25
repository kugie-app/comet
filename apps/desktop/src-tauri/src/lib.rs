mod accounts;
mod ai;
mod compose;
mod crash;
mod desktop;
mod diag;
mod error;
mod mail;
mod reader;
mod remind;
mod search;
mod sort;
mod state;
mod sync;
mod unsubscribe;
mod update;

use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, Manager};

pub use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    diag::install_panic_hook();
    tauri::Builder::default()
        .plugin(diag::log_plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let launched = std::time::Instant::now();
            log::info!("launch version={}", app.package_info().version);
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let opening = std::time::Instant::now();
            let state = Arc::new(AppState::new(&dir.join("comet.db"))?);
            // Includes upgrading the database after an update.
            log::info!("store_opened ms={}", opening.elapsed().as_millis());
            // Crash reports start only if the user said yes; a change applies from the next launch.
            let consent = state.store().setting(crash::CONSENT_KEY).ok().flatten();
            if let Some(guard) = crash::init(consent.as_deref(), &app.package_info().version.to_string()) {
                app.manage(CrashGuard(guard));
            }
            let handle = app.handle().clone();
            let for_badge = state.clone();
            let emit: sync::Emit = Arc::new(move |event, payload| {
                match event {
                    "people-mail" => desktop_notify(&handle, &payload),
                    "mail-changed" => desktop_badge(&handle, &for_badge),
                    _ => {}
                }
                let _ = handle.emit(event, payload);
            });
            desktop_badge(app.handle(), &state);
            main_window(app)?;
            // Closing the window hides it; sync and send-later keep running until ⌘Q.
            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                window.on_window_event(move |e| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                });
            }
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
            tauri::async_runtime::spawn(update::run(app.handle().clone()));
            // Background sync: once at launch, then every 60 seconds. The UI also asks on focus.
            tauri::async_runtime::spawn(async move {
                loop {
                    sync.sync_all().await;
                    tokio::time::sleep(Duration::from_secs(60)).await;
                }
            });
            log::info!("launch_ready ms={}", launched.elapsed().as_millis());
            Ok(())
        })
        // Every command that touches the store is `async` or `#[tauri::command(async)]`: Tauri runs a
        // plain sync command on the main thread, so waiting there for the store lock froze the window.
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
            mail::addresses_list,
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
            update::app_restart,
            diag::diag_ping,
            diag::diag_report,
            crash::crash_reports_status,
            crash::crash_test,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Setup is done by now.
            if let tauri::RunEvent::Ready = event {
                diag::watch_main_thread(app.clone());
            }
            // Clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
        });
}

/// Builds the main window (`create: false` in tauri.conf.json) so it can route links.
///
/// A message's HTML sits in an iframe sandboxed without `allow-scripts`. WebKit runs no event
/// listener on such a document, not even Comet's own, so the reader's click handler never sees a
/// link click. What does happen: every link there has `target="_blank"`, so WebKit asks for a new
/// window, and that request lands here. Web links go to the default browser, `mailto:` to the
/// composer, and no window is ever opened inside Comet.
fn main_window(app: &tauri::App) -> tauri::Result<()> {
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main").cloned() else {
        return Ok(());
    };
    let handle = app.handle().clone();
    tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
        .on_new_window(move |url, _| {
            match url.scheme() {
                "http" | "https" => {
                    use tauri_plugin_opener::OpenerExt;
                    if let Err(e) = handle.opener().open_url(url.as_str(), None::<&str>) {
                        log::warn!("link_open_failed error={e}");
                        let _ = handle.emit("link-open-failed", ());
                    }
                }
                "mailto" => {
                    let _ = handle.emit("open-mailto", url.as_str());
                }
                other => log::info!("link_not_opened scheme={other}"),
            }
            tauri::webview::NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

/// Keeps the crash reporter alive for the life of the app.
struct CrashGuard(#[allow(dead_code)] sentry::ClientInitGuard);

/// Shows a macOS notification for each new conversation from a person.
fn desktop_notify(app: &tauri::AppHandle, payload: &serde_json::Value) {
    use tauri_plugin_notification::NotificationExt;
    let Ok(mail) = serde_json::from_value::<Vec<desktop::NewMail>>(payload.clone()) else { return };
    for (title, body) in desktop::notifications(&mail) {
        let _ = app.notification().builder().title(title).body(body).show();
    }
}

/// The Dock badge counts unread conversations from people in the inbox.
fn desktop_badge(app: &tauri::AppHandle, state: &AppState) {
    let count = {
        let store = state.store();
        if desktop::badge_on(&store) { store.unread_conversations().unwrap_or(0) } else { 0 }
    };
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if count > 0 { Some(count) } else { None });
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod sync_tests;
#[cfg(test)]
mod ai_tests;
