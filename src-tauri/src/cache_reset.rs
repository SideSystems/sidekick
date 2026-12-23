//! "Clear browser cache" in the diagnostics: a marker is written, the app restarts, and the next start clears the browser's
//! data before any window exists. No page is running then that could write its data back, and nothing holds the files.
//!
//! Settings (`app-state.json`) and accounts (the system credential store) live elsewhere and are kept.

use std::fs;
use std::path::Path;

use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};

/// Written before the restart; taken by the next start.
const RESET_CACHE_MARKER: &str = "reset-webview-cache";

#[cfg(any(windows, test))]
fn write_request(config_dir: &Path) -> AppResult<()> {
    let failed = |e: std::io::Error| AppError::Storage { message: e.to_string() };
    fs::create_dir_all(config_dir).map_err(failed)?;
    fs::write(config_dir.join(RESET_CACHE_MARKER), b"1").map_err(failed)
}

/// Whether a reset was asked for. The marker goes first, so a crash while clearing cannot repeat on every start; one that
/// cannot be deleted does not count, or every start would clear.
fn take_request(config_dir: &Path) -> bool {
    match fs::remove_file(config_dir.join(RESET_CACHE_MARKER)) {
        Ok(()) => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => {
            log::warn!("browser cache reset: could not delete the request, not clearing: {e}");
            false
        }
    }
}

/// Whether this start has to clear the browser's data. Call once, before the first window is created.
pub fn take_pending<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.path().app_config_dir().is_ok_and(|dir| take_request(&dir))
}

/// Deletes WebView2's data: the main profile and the Twitch window's own.
#[cfg(any(windows, test))]
pub fn remove_webview2_data(local_data_dir: &Path) -> bool {
    let main = remove_folder(local_data_dir, "EBWebView");
    let twitch = remove_folder(local_data_dir, crate::twitch_web::PROFILE_DIR);
    main && twitch
}

#[cfg(any(windows, test))]
fn remove_folder(local_data_dir: &Path, name: &str) -> bool {
    const ATTEMPTS: u32 = 15;
    let folder = local_data_dir.join(name);
    if !folder.exists() {
        log::info!("browser cache reset: {name} already absent");
        return true;
    }
    // Right after an in-app restart the previous WebView2 process may still be releasing file handles.
    for attempt in 1..=ATTEMPTS {
        match fs::remove_dir_all(&folder) {
            Ok(()) => {
                log::info!("browser cache reset: removed {name} (attempt {attempt})");
                return true;
            }
            Err(_) if attempt < ATTEMPTS => std::thread::sleep(std::time::Duration::from_millis(200)),
            Err(e) => log::warn!("browser cache reset: could not fully remove {name}: {e}"),
        }
    }
    false
}

/// Asks the next start to clear the browser's data, and restarts the app.
#[cfg(windows)]
#[tauri::command]
pub fn reset_webview_cache<R: Runtime>(app: AppHandle<R>) -> AppResult<()> {
    let dir = app.path().app_config_dir().map_err(|e| AppError::Storage { message: e.to_string() })?;
    write_request(&dir)?;
    log::info!("browser cache reset requested; restarting");
    crate::browser::app_restart(app);
    Ok(())
}

#[cfg(not(windows))]
#[tauri::command]
pub fn reset_webview_cache() -> AppResult<()> {
    Err(AppError::invalid_request("not available yet"))
}

#[cfg(test)]
mod tests {
    use super::{remove_webview2_data, take_request, write_request, RESET_CACHE_MARKER};
    use std::path::{Path, PathBuf};

    /// A folder of its own for each test, deleted afterwards.
    struct TempDir(PathBuf);

    impl std::ops::Deref for TempDir {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn temp_dir(name: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!("sidekick-cache-reset-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    #[test]
    fn a_request_is_taken_once() {
        let dir = temp_dir("take-once");
        assert!(!take_request(&dir));
        write_request(&dir).unwrap();
        assert!(take_request(&dir));
        assert!(!take_request(&dir));
    }

    #[test]
    fn a_marker_from_an_older_version_still_counts() {
        for content in ["1", ""] {
            let dir = temp_dir("old-marker");
            std::fs::write(dir.join(RESET_CACHE_MARKER), content).unwrap();
            assert!(take_request(&dir));
        }
    }

    #[test]
    fn removes_only_webview2_data() {
        let dir = temp_dir("webview2");
        std::fs::create_dir_all(dir.join("EBWebView/Default")).unwrap();
        std::fs::create_dir_all(dir.join("twitch-profile/EBWebView")).unwrap();
        std::fs::write(dir.join("app-state.json"), "{}").unwrap();
        assert!(remove_webview2_data(&dir));
        assert!(!dir.join("EBWebView").exists());
        assert!(!dir.join("twitch-profile").exists());
        assert!(dir.join("app-state.json").exists());
        assert!(remove_webview2_data(&dir), "already gone counts as done");
    }
}
