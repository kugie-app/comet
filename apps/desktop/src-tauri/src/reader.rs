//! The thread reader's backend: inline images, attachments and the remote-image allowlist.
//!
//! Comet keeps parsed bodies, not raw messages, so inline images and attachments are fetched
//! from Gmail when the reader asks for them. Attachments land in the app's cache folder first:
//! Quick Look opens them from there, and Save copies them to Downloads.

use base64::Engine;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;

/// `cid:` → `data:` URLs for a message's inline images. Empty when it has none.
pub async fn inline_images(state: &AppState, account: &str, id: &str) -> CmdResult<BTreeMap<String, String>> {
    let has_inline = state
        .store()
        .message(account, id)?
        .map(|m| m.attachments.iter().any(|a| a.content_id.is_some()))
        .unwrap_or(false);
    if !has_inline {
        return Ok(BTreeMap::new());
    }
    let raw = state.gmail.get_raw(account, id).await?;
    let b64 = base64::engine::general_purpose::STANDARD;
    Ok(comet_gmail::mime::inline_images(&raw)?
        .into_iter()
        .map(|(cid, mime, bytes)| (cid, format!("data:{mime};base64,{}", b64.encode(bytes))))
        .collect())
}

/// Fetches one attachment into `dir` and returns its path.
pub async fn fetch_attachment(state: &AppState, account: &str, id: &str, index: usize, dir: &Path) -> CmdResult<PathBuf> {
    let raw = state.gmail.get_raw(account, id).await?;
    let (name, _mime, bytes) = comet_gmail::mime::attachment(&raw, index)?;
    let dir = dir.join(safe_name(id));
    std::fs::create_dir_all(&dir).map_err(io)?;
    let path = dir.join(safe_name(&name));
    std::fs::write(&path, bytes).map_err(io)?;
    Ok(path)
}

fn io(e: std::io::Error) -> CmdError {
    CmdError::invalid(format!("Could not write the attachment: {e}"))
}

/// A file name that cannot leave its folder or hide.
pub fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '\0') || c.is_control() { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').to_string();
    if trimmed.is_empty() { "attachment".into() } else { trimmed }
}

/// `dir/name`, or `dir/name (2).ext` and so on when that file exists.
pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = p.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("some name is free")
}

#[tauri::command]
pub async fn message_inline_images(
    state: State<'_, Arc<AppState>>,
    account: String,
    message_id: String,
) -> CmdResult<BTreeMap<String, String>> {
    inline_images(&state, &account, &message_id).await
}

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum AttachmentMode {
    QuickLook,
    Save,
}

#[tauri::command]
pub async fn attachment_open(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    account: String,
    message_id: String,
    index: usize,
    mode: AttachmentMode,
) -> CmdResult<String> {
    let cache = app.path().app_cache_dir().map_err(|e| CmdError::invalid(e.to_string()))?.join("attachments");
    let path = fetch_attachment(&state, &account, &message_id, index, &cache).await?;
    match mode {
        AttachmentMode::QuickLook => {
            std::process::Command::new("qlmanage")
                .arg("-p")
                .arg(&path)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .map_err(io)?;
            Ok(path.display().to_string())
        }
        AttachmentMode::Save => {
            let downloads = app.path().download_dir().map_err(|e| CmdError::invalid(e.to_string()))?;
            let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("attachment").to_string();
            let target = unique_path(&downloads, &name);
            std::fs::copy(&path, &target).map_err(io)?;
            let _ = tauri_plugin_opener::reveal_item_in_dir(&target);
            Ok(target.display().to_string())
        }
    }
}

#[tauri::command(async)]
pub fn images_allow_sender(state: State<'_, Arc<AppState>>, email: String) -> CmdResult<()> {
    state.store().allow_images(&email)?;
    Ok(())
}

#[tauri::command(async)]
pub fn images_allowed(state: State<'_, Arc<AppState>>, email: String) -> CmdResult<bool> {
    Ok(state.store().images_allowed(&email)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_in_their_folder() {
        assert_eq!(safe_name("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name("  "), "attachment");
        assert_eq!(safe_name("Contract-January-v3.pdf"), "Contract-January-v3.pdf");
    }

    #[test]
    fn saved_files_never_overwrite() {
        let dir = std::env::temp_dir().join(format!("comet-unique-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.pdf"), b"x").unwrap();
        std::fs::write(dir.join("a (2).pdf"), b"x").unwrap();
        assert_eq!(unique_path(&dir, "a.pdf"), dir.join("a (3).pdf"));
        assert_eq!(unique_path(&dir, "b.pdf"), dir.join("b.pdf"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
