//! "Clear browser cache" in the diagnostics: a marker is written, the app restarts, and the next start clears the browser's
//! data before any window exists. No page is running then that could write its data back, and nothing holds the files.
//!
//! Settings (`app-state.json`) and accounts (the system credential store) live elsewhere and are kept.

use std::fs;
use std::path::Path;
#[cfg(not(windows))]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(any(not(windows), test))]
use std::time::Duration;

#[cfg(any(not(windows), test))]
use tokio::sync::oneshot;

use tauri::{AppHandle, Manager, Runtime};

use crate::error::{AppError, AppResult};

/// Written before the restart; taken by the next start.
const RESET_CACHE_MARKER: &str = "reset-webview-cache";
/// Locked by the process that asked for a reset for as long as it lives.
#[cfg(not(windows))]
const LOCK_FILE: &str = "reset-webview-cache.lock";
/// How long the next start waits for that process to end.
#[cfg(not(windows))]
const EXIT_TIMEOUT: Duration = Duration::from_secs(5);
/// How long it waits for WebKit to clear. The windows open afterwards either way.
#[cfg(not(windows))]
const CLEAR_TIMEOUT: Duration = Duration::from_secs(10);

#[cfg(not(windows))]
static IN_PROGRESS: AtomicBool = AtomicBool::new(false);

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

/// The lock that tells the next start whether the process that asked for the reset is gone. The system releases it when that
/// process ends, however it ends. A process ID would not do: it can be reused, and an AppImage's runtime sits in between.
/// `None` while another holder lives.
#[cfg(not(windows))]
fn try_lock(config_dir: &Path) -> std::io::Result<Option<fs::File>> {
    use std::os::fd::AsRawFd;
    fs::create_dir_all(config_dir)?;
    let file = fs::OpenOptions::new().create(true).truncate(false).write(true).open(config_dir.join(LOCK_FILE))?;
    // SAFETY: the descriptor belongs to `file`, which is open.
    if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } == 0 {
        return Ok(Some(file));
    }
    match std::io::Error::last_os_error() {
        e if e.kind() == std::io::ErrorKind::WouldBlock => Ok(None),
        e => Err(e),
    }
}

/// Checks `ready` until it is true. False when `limit` passes first.
#[cfg(any(not(windows), test))]
async fn wait_until(mut ready: impl FnMut() -> bool, limit: Duration) -> bool {
    tokio::time::timeout(limit, async {
        while !ready() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .is_ok()
}

/// Waits for WebKit's callback, which sends on `done`; it drops the sender when it could not clear.
#[cfg(any(not(windows), test))]
async fn wait_for_clear(done: oneshot::Receiver<()>, limit: Duration) -> AppResult<()> {
    let failed = |what: &str| AppError::Storage { message: format!("clearing the browser data {what}") };
    match tokio::time::timeout(limit, done).await {
        Ok(Ok(())) => Ok(()),
        Ok(Err(_)) => Err(failed("was dropped")),
        Err(_) => Err(failed("timed out")),
    }
}

/// Clears WebKitGTK's data through its own API: its files lie next to `app-state.json` and the logs. The data manager is set up
/// like wry's, so it finds the same files, cookies included.
#[cfg(target_os = "linux")]
async fn clear_webkit_data(app: &AppHandle) -> AppResult<()> {
    use webkit2gtk::{CookieManagerExt, CookiePersistentStorage, WebContext, WebsiteDataManager, WebsiteDataTypes};
    use webkit2gtk::{WebsiteDataManagerExt, WebsiteDataManagerExtManual};

    let failed = |e: tauri::Error| AppError::Storage { message: format!("could not clear the browser data: {e}") };
    let data = app.path().app_local_data_dir().map_err(failed)?;
    let (tx, rx) = oneshot::channel::<()>();
    app.run_on_main_thread(move || {
        let folder = data.to_string_lossy();
        let manager = WebsiteDataManager::builder().base_data_directory(&*folder).base_cache_directory(&*folder).build();
        if let Some(cookies) = manager.cookie_manager() {
            cookies.set_persistent_storage(&data.join("cookies").to_string_lossy(), CookiePersistentStorage::Text);
        }
        let _context = WebContext::builder().website_data_manager(&manager).build();
        manager.clear(WebsiteDataTypes::ALL, glib::TimeSpan::from_seconds(0), None::<&webkit2gtk::gio::Cancellable>, move |result| {
            match result {
                Ok(()) => drop(tx.send(())),
                Err(e) => log::warn!("browser cache reset: WebKit reported {e}"),
            }
        });
    })
    .map_err(failed)?;
    wait_for_clear(rx, CLEAR_TIMEOUT).await
}

/// Clears the default WKWebsiteDataStore, which every window that is not incognito uses.
#[cfg(target_os = "macos")]
async fn clear_webkit_data(app: &AppHandle) -> AppResult<()> {
    use objc2_foundation::NSDate;
    use objc2_web_kit::WKWebsiteDataStore;

    let (tx, rx) = oneshot::channel::<()>();
    app.run_on_main_thread(move || {
        let Some(mtm) = objc2::MainThreadMarker::new() else { return };
        // The block type is `Fn`, the sender can be used only once.
        let tx = std::cell::Cell::new(Some(tx));
        let done = block2::RcBlock::new(move || {
            if let Some(tx) = tx.take() {
                let _ = tx.send(());
            }
        });
        // SAFETY: on the main thread, as WebKit requires; WebKit copies the block and calls it on the main thread.
        unsafe {
            let types = WKWebsiteDataStore::allWebsiteDataTypes(mtm);
            let since = NSDate::dateWithTimeIntervalSince1970(0.0);
            WKWebsiteDataStore::defaultDataStore(mtm).removeDataOfTypes_modifiedSince_completionHandler(&types, &since, &done);
        }
    })
    .map_err(|e| AppError::Storage { message: format!("could not clear the browser data: {e}") })?;
    wait_for_clear(rx, CLEAR_TIMEOUT).await
}

/// Clears the browser's data, then calls `open` to open the first windows, whether clearing worked or not. Returns at once: the
/// work happens off the main thread, which WebKit needs for its callback.
#[cfg(not(windows))]
pub fn clear_then<F>(app: AppHandle, open: F)
where
    F: FnOnce(&AppHandle) + Send + 'static,
{
    IN_PROGRESS.store(true, Ordering::Relaxed);
    tauri::async_runtime::spawn(async move {
        match clear_after_exit(&app).await {
            Ok(()) => log::info!("browser cache reset: WebKit data cleared"),
            Err(e) => log::warn!("browser cache reset: {e}"),
        }
        open(&app);
        IN_PROGRESS.store(false, Ordering::Relaxed);
    });
}

/// Clears once the process that asked for it is gone, and with it the pages that could write their data back.
#[cfg(not(windows))]
async fn clear_after_exit(app: &AppHandle) -> AppResult<()> {
    let dir = app.path().app_config_dir().map_err(|e| AppError::Storage { message: e.to_string() })?;
    if !wait_until(|| matches!(try_lock(&dir), Ok(Some(_))), EXIT_TIMEOUT).await {
        return Err(AppError::Storage { message: "the previous SideKick is still running, nothing was cleared".into() });
    }
    clear_webkit_data(app).await
}

/// Whether this start is still clearing, so no window may open yet.
pub fn in_progress() -> bool {
    #[cfg(not(windows))]
    return IN_PROGRESS.load(Ordering::Relaxed);
    #[cfg(windows)]
    false
}

/// Asks the next start to clear the browser's data, and restarts the app.
#[tauri::command]
pub fn reset_webview_cache<R: Runtime>(app: AppHandle<R>) -> AppResult<()> {
    let dir = app.path().app_config_dir().map_err(|e| AppError::Storage { message: e.to_string() })?;
    #[cfg(not(windows))]
    let lock = try_lock(&dir)
        .map_err(|e| AppError::Storage { message: e.to_string() })?
        .ok_or_else(|| AppError::invalid_request("a reset is already running"))?;
    write_request(&dir)?;
    // Held until this process ends (see `try_lock`).
    #[cfg(not(windows))]
    std::mem::forget(lock);
    log::info!("browser cache reset requested; restarting");
    crate::browser::app_restart(app);
    Ok(())
}

#[cfg(test)]
mod tests {
    #[cfg(not(windows))]
    use super::try_lock;
    use super::{remove_webview2_data, take_request, wait_for_clear, wait_until, write_request, RESET_CACHE_MARKER};
    use crate::error::AppError;
    use std::path::{Path, PathBuf};
    use std::time::Duration;
    use tokio::sync::oneshot;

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

    #[tokio::test]
    async fn clearing_ends_when_webkit_confirms() {
        let (tx, rx) = oneshot::channel();
        tx.send(()).unwrap();
        assert!(wait_for_clear(rx, Duration::from_secs(5)).await.is_ok());
    }

    #[tokio::test]
    async fn clearing_gives_up_when_webkit_never_answers() {
        let (_tx, rx) = oneshot::channel();
        let result = wait_for_clear(rx, Duration::from_millis(10)).await;
        assert!(matches!(result, Err(AppError::Storage { message }) if message.contains("timed out")));
    }

    #[tokio::test]
    async fn clearing_fails_at_once_when_the_callback_is_dropped() {
        let (tx, rx) = oneshot::channel::<()>();
        drop(tx);
        let result = wait_for_clear(rx, Duration::from_secs(5)).await;
        assert!(matches!(result, Err(AppError::Storage { message }) if message.contains("dropped")));
    }

    #[tokio::test]
    async fn waits_for_the_old_process_but_not_forever() {
        let mut checks = 0;
        let gone_on_third_check = || {
            checks += 1;
            checks >= 3
        };
        assert!(wait_until(gone_on_third_check, Duration::from_secs(5)).await);
        assert!(!wait_until(|| false, Duration::from_millis(10)).await);
    }

    #[cfg(not(windows))]
    #[test]
    fn the_lock_is_free_only_after_its_holder_is_gone() {
        let dir = temp_dir("lock");
        let held = try_lock(&dir).unwrap().expect("free at first");
        assert!(try_lock(&dir).unwrap().is_none());
        drop(held);
        assert!(try_lock(&dir).unwrap().is_some());
    }
}
