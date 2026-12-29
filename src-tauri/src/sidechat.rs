//! SideChat: the streamer's own chat in a window of its own, for a second screen. One at a time. Unlike the chat pop-out it does not
//! take the chat over from the main window, and it always shows the signed-in user's own channel: the page reads the channel from the
//! session, never from the address. The window-state plugin remembers its size and place by its label.
//!
//! It can also be the only window: start with `--sidechat`, or choose "start with only SideChat" in its settings (a marker file in the
//! app's data folder, which the page cannot ask for at startup). The main window is built again from the tray, SideChat's button or a
//! second launch without the argument.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const SIDECHAT_WINDOW: &str = "sidechat";
const STARTUP_MARKER: &str = "sidechat-only";

/// Whether the command line asks for SideChat alone.
pub fn wants_sidechat<S: AsRef<str>>(args: &[S]) -> bool {
    args.iter().any(|a| a.as_ref() == "--sidechat")
}

fn marker(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|dir| dir.join(STARTUP_MARKER))
}

/// Whether SideKick was set to start with SideChat alone.
pub fn startup_only(app: &AppHandle) -> bool {
    marker(app).is_some_and(|path| path.exists())
}

/// Opens SideChat, or brings the open one up.
pub fn open_window(app: &AppHandle, on_top: bool) -> AppResult<()> {
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open SideChat: {e}"));
    if let Some(window) = app.get_webview_window(SIDECHAT_WINDOW) {
        let _ = window.unminimize();
        let _ = window.set_always_on_top(on_top);
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(app, SIDECHAT_WINDOW, WebviewUrl::App("index.html?sidechat=1".into()))
        .title("SideChat — SideKick")
        .inner_size(420.0, 760.0)
        .min_inner_size(260.0, 320.0)
        .always_on_top(on_top)
        .background_color(tauri::webview::Color(10, 12, 11, 255))
        .theme(Some(tauri::Theme::Dark))
        .additional_browser_args(&crate::browser::browser_args())
        // Files dropped on the chat go to the page, as in the main window.
        .disable_drag_drop_handler()
        .build()
        .map_err(failed)?;
    crate::browser::configure_webview(&window);
    Ok(())
}

/// Opens SideChat from the event loop's own thread (the tray, a second launch), where building a window would hang: it is built on another.
pub fn open_window_later(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = open_window(&app, false) {
            log::error!("{e}");
        }
    });
}

#[tauri::command]
pub async fn sidechat_open(app: AppHandle, on_top: bool) -> AppResult<()> {
    open_window(&app, on_top)
}

/// Keeps SideChat above other windows, or lets it sink again.
#[tauri::command]
pub fn sidechat_set_on_top(app: AppHandle, on_top: bool) {
    if let Some(window) = app.get_webview_window(SIDECHAT_WINDOW) {
        let _ = window.set_always_on_top(on_top);
    }
}

/// Whether SideChat is open.
pub fn is_open(app: &AppHandle) -> bool {
    app.get_webview_window(SIDECHAT_WINDOW).is_some()
}

/// For the updater: it does not restart the app under an open SideChat.
#[tauri::command]
pub fn sidechat_is_open(app: AppHandle) -> bool {
    is_open(&app)
}

#[tauri::command]
pub fn sidechat_startup_only(app: AppHandle) -> bool {
    startup_only(&app)
}

/// Chooses whether SideKick starts with SideChat alone.
#[tauri::command]
pub fn sidechat_set_startup_only(app: AppHandle, only: bool) -> AppResult<()> {
    let Some(path) = marker(&app) else {
        return Err(AppError::invalid_request("no place to keep the choice"));
    };
    let io = |e: std::io::Error| AppError::invalid_request(format!("could not save the choice: {e}"));
    if only {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(io)?;
        }
        std::fs::write(&path, b"").map_err(io)
    } else if path.exists() {
        std::fs::remove_file(&path).map_err(io)
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The window gets no IPC until it is listed in the capability file, and then it is dead: this keeps the two in step.
    #[test]
    fn the_capability_file_lists_the_window() {
        let capability = include_str!("../capabilities/main.json");
        assert!(capability.contains(&format!("\"{}\"", SIDECHAT_WINDOW)));
    }

    #[test]
    fn the_argument_asks_for_sidechat_alone() {
        assert!(wants_sidechat(&["sidekick.exe", "--sidechat"]));
        assert!(!wants_sidechat(&["sidekick.exe"]));
        assert!(!wants_sidechat(&["sidekick.exe", "--sidechat-not"]));
    }
}
