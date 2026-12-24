//! Multistream picture in picture: a stream in a small frameless window of its own that stays above other windows. Unlike the
//! browser's picture in picture there can be one per stream. Each window is labelled by its channel, so the window-state plugin
//! remembers where each stream's window was left; every window is told which streams are out, and the multistream's tile for
//! one of them shows a placeholder meanwhile.

use std::collections::BTreeSet;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const PIP_PREFIX: &str = "pip-";
/// Sent to every window with the channels that play in a window of their own.
const CHANGED_EVENT: &str = "pip://changed";

#[derive(Default)]
pub struct PipState {
    slugs: Mutex<BTreeSet<String>>,
}

fn label(slug: &str) -> String {
    format!("{PIP_PREFIX}{}", slug.to_lowercase())
}

fn announce<R: Runtime>(app: &AppHandle<R>, change: impl FnOnce(&mut BTreeSet<String>)) {
    let list: Vec<String> = match app.state::<PipState>().slugs.lock() {
        Ok(mut slugs) => {
            change(&mut slugs);
            slugs.iter().cloned().collect()
        }
        Err(_) => return,
    };
    let _ = app.emit(CHANGED_EVENT, list);
}

/// The channels that play in a window of their own.
#[tauri::command]
pub fn pip_list(state: State<'_, PipState>) -> Vec<String> {
    state.slugs.lock().map(|slugs| slugs.iter().cloned().collect()).unwrap_or_default()
}

/// Opens the stream in its own window, or brings its open one up.
#[tauri::command]
pub async fn pip_open(app: AppHandle, slug: String) -> AppResult<()> {
    if !crate::twitch::is_channel_key(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let slug = slug.to_lowercase();
    if let Some(window) = app.get_webview_window(&label(&slug)) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open the stream window: {e}"));
    let builder = WebviewWindowBuilder::new(&app, label(&slug), WebviewUrl::App(format!("index.html?pip={slug}").into()))
        .title(format!("{slug} — SideKick"))
        .inner_size(480.0, 270.0)
        .min_inner_size(240.0, 135.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(false)
        .background_color(tauri::webview::Color(0, 0, 0, 255))
        .theme(Some(tauri::Theme::Dark))
        .additional_browser_args(&crate::browser::browser_args());
    // The video is drawn on a surface under the page (native_player::backend).
    #[cfg(target_os = "linux")]
    let builder = builder.transparent(crate::native_player::backend::wants_transparent_window());
    let window = builder.build().map_err(failed)?;
    crate::browser::configure_webview(&window);
    // Several can be out at once.
    #[cfg(target_os = "linux")]
    crate::native_player::install(&window, true);
    announce(&app, |slugs| {
        slugs.insert(slug);
    });
    Ok(())
}

/// Closes the stream's own window; it plays in its tile again.
#[tauri::command]
pub fn pip_close(app: AppHandle, slug: String) {
    if let Some(window) = app.get_webview_window(&label(&slug)) {
        let _ = window.close();
    }
}

/// Closes every stream window (the main window went into the tray or closed).
pub fn close_all<R: Runtime>(app: &AppHandle<R>) {
    for (name, window) in app.webview_windows() {
        if name.starts_with(PIP_PREFIX) {
            let _ = window.close();
        }
    }
}

/// A stream window is gone: its stream is back in the multistream.
pub fn on_closed<R: Runtime>(app: &AppHandle<R>, window_label: &str) {
    if let Some(slug) = window_label.strip_prefix(PIP_PREFIX) {
        let slug = slug.to_string();
        announce(app, |slugs| {
            slugs.remove(&slug);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The windows get no IPC until they are listed in the capability file.
    #[test]
    fn the_capability_file_lists_the_windows() {
        let capability = include_str!("../capabilities/main.json");
        assert!(capability.contains(&format!("\"{PIP_PREFIX}*\"")));
    }

    #[test]
    fn the_label_is_the_lowercase_channel() {
        assert_eq!(label("NightOwl"), "pip-nightowl");
    }
}
