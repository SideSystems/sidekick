//! The chat in a window of its own, for a streamer's second screen. One at a time, showing one channel's chat; the main
//! window shows a placeholder for that channel's chat meanwhile. The window-state plugin remembers its size and place by
//! its label, so it opens again on the screen it was left on.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const CHAT_POPOUT_WINDOW: &str = "chat-popout";
/// Sent to every window with the channel whose chat is popped out, or null once it is back.
const CHANGED_EVENT: &str = "chat-popout://changed";

#[derive(Default)]
pub struct PopoutState {
    slug: Mutex<Option<String>>,
}

fn announce<R: Runtime>(app: &AppHandle<R>, slug: Option<String>) {
    if let Ok(mut current) = app.state::<PopoutState>().slug.lock() {
        current.clone_from(&slug);
    }
    let _ = app.emit(CHANGED_EVENT, slug);
}

/// The channel whose chat is popped out, if any.
#[tauri::command]
pub fn chat_popout_slug(state: State<'_, PopoutState>) -> Option<String> {
    state.slug.lock().ok().and_then(|slug| slug.clone())
}

/// Opens the channel's chat in its own window, or moves the open one to this channel and brings it up.
#[tauri::command]
pub async fn chat_popout_open(app: AppHandle, slug: String) -> AppResult<()> {
    if !crate::twitch::is_channel_key(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open the chat window: {e}"));
    let title = format!("{slug} — Chat — SideKick");

    if let Some(window) = app.get_webview_window(CHAT_POPOUT_WINDOW) {
        let mut url = window.url().map_err(failed)?;
        let query = format!("chat={slug}");
        if url.query() != Some(query.as_str()) {
            url.set_query(Some(&query));
            window.navigate(url).map_err(failed)?;
        }
        let _ = window.set_title(&title);
        let _ = window.unminimize();
        let _ = window.set_focus();
    } else {
        let window = WebviewWindowBuilder::new(&app, CHAT_POPOUT_WINDOW, WebviewUrl::App(format!("index.html?chat={slug}").into()))
            .title(&title)
            .inner_size(380.0, 780.0)
            .min_inner_size(220.0, 320.0)
            .background_color(tauri::webview::Color(11, 11, 12, 255))
            .theme(Some(tauri::Theme::Dark))
            .additional_browser_args(&crate::browser::browser_args())
            // Files dropped on the chat go to the page, as in the main window.
            .disable_drag_drop_handler()
            .build()
            .map_err(failed)?;
        crate::browser::configure_webview(&window);
    }
    announce(&app, Some(slug));
    Ok(())
}

/// Closes the chat window; the chat goes back into the main window.
#[tauri::command]
pub fn chat_popout_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window(CHAT_POPOUT_WINDOW) {
        let _ = window.close();
    }
}

/// The chat window is gone (closed by the user or by us): tell the main window to show the chat again.
pub fn on_closed<R: Runtime>(app: &AppHandle<R>) {
    announce(app, None);
}
