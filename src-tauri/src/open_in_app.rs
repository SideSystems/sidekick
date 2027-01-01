//! Links clicked in a window other than the main one (SideChat, the popped-out chat): a channel opens in the main window, built
//! again when SideChat has been the only one, and a clip plays in a window of its own, bigger than a chat.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const CLIP_WINDOW: &str = "clip";
/// Tells the main window there is a channel to open; it takes it with `app_take_pending_channel`.
const OPEN_CHANNEL_EVENT: &str = "app://open-channel";

/// The channel the main window should open next. Kept here, not only sent, because a main window that is being built has no
/// listener yet: it takes the channel once it has started.
#[derive(Default)]
pub struct PendingChannel(Mutex<Option<Pending>>);

/// A channel to open, and whether in a panel of its own (from the taskbar's jump list, while SideKick runs).
#[derive(serde::Serialize, Clone)]
pub struct Pending {
    target: String,
    tab: bool,
}

/// Kick clip ids: `clip_` and 10 to 40 letters and digits. Twitch clips: `twitch:` and a slug of 5 to 100 letters, digits, `-` and `_`. Medal clips: `medal:` and Medal's id.
fn is_clip_id(id: &str) -> bool {
    if let Some(medal) = id.strip_prefix("medal:") {
        return crate::medal::is_id(medal);
    }
    if let Some(slug) = id.strip_prefix("twitch:") {
        return (5..=100).contains(&slug.len()) && slug.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    }
    id.strip_prefix("clip_").is_some_and(|rest| (10..=40).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// Validates `slug` and turns the optional target flags into the path the main window navigates to.
fn channel_target(slug: &str, video: Option<u64>, at: Option<u32>, rewind: Option<u64>, dashboard: bool) -> AppResult<String> {
    if !crate::twitch::is_channel_key(slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    if dashboard {
        if slug.starts_with("twitch:") {
            return Err(AppError::invalid_request("mod dashboard is for Kick channels"));
        }
        return Ok(format!("{slug}/mod"));
    }
    Ok(match (video, at) {
        (Some(video), Some(at)) => format!("{slug}/videos/{video}?t={at}"),
        (Some(video), None) => format!("{slug}/videos/{video}"),
        _ => match rewind {
            Some(ms) => format!("{slug}?rewind={ms}"),
            None => slug.to_string(),
        },
    })
}

/// Opens a channel in the main window and brings that window up; with `video`, one of its recordings from second `at`, with
/// `rewind`, its live stream from that moment (ms), or with `dashboard`, its moderator dashboard.
#[tauri::command]
pub async fn app_open_channel(
    app: AppHandle,
    state: State<'_, PendingChannel>,
    slug: String,
    video: Option<u64>,
    at: Option<u32>,
    rewind: Option<u64>,
    dashboard: Option<bool>,
) -> AppResult<()> {
    let target = channel_target(&slug, video, at, rewind, dashboard.unwrap_or(false))?;
    request(&app, &state, target, false);
    Ok(())
}

fn request(app: &AppHandle, state: &PendingChannel, target: String, tab: bool) {
    if let Ok(mut pending) = state.0.lock() {
        *pending = Some(Pending { target, tab });
    }
    crate::show_main_window(app);
    let _ = app.emit_to("main", OPEN_CHANNEL_EVENT, ());
}

/// A channel from the jump list (a checked channel key), for a SideKick that runs: in a new panel when the main window is there.
pub fn open_from_jump_list(app: &AppHandle, key: String) {
    let tab = app.get_webview_window("main").is_some();
    request(app, &app.state::<PendingChannel>(), key, tab);
}

/// A channel from the jump list at start: the main window, built next, takes it once its page runs.
pub fn open_at_start(app: &AppHandle, key: String) {
    if let Ok(mut pending) = app.state::<PendingChannel>().0.lock() {
        *pending = Some(Pending { target: key, tab: false });
    }
}

/// The channel (or `<slug>/videos/<id>?t=<s>`, `<slug>?rewind=<ms>`) waiting to be opened, once: the main window asks on start and on `app://open-channel`.
#[tauri::command]
pub fn app_take_pending_channel(state: State<'_, PendingChannel>) -> Option<Pending> {
    state.0.lock().ok().and_then(|mut pending| pending.take())
}

/// Plays a clip in its own window; a second clip replaces the first in the same window.
#[tauri::command]
pub async fn clip_window_open(app: AppHandle, id: String) -> AppResult<()> {
    if !is_clip_id(&id) {
        return Err(AppError::invalid_request("not a clip id"));
    }
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open the clip window: {e}"));
    if let Some(window) = app.get_webview_window(CLIP_WINDOW) {
        let mut url = window.url().map_err(failed)?;
        url.set_query(Some(&format!("clip={id}")));
        window.navigate(url).map_err(failed)?;
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(&app, CLIP_WINDOW, WebviewUrl::App(format!("index.html?clip={id}").into()))
        .title("Clip — SideKick")
        .decorations(false)
        .inner_size(1000.0, 680.0)
        .min_inner_size(480.0, 360.0)
        .background_color(tauri::webview::Color(11, 11, 12, 255))
        .theme(Some(tauri::Theme::Dark))
        .additional_browser_args(&crate::browser::browser_args());
    // The video is drawn on a surface under the page (native_player::backend).
    #[cfg(target_os = "linux")]
    let builder = builder.transparent(crate::native_player::backend::wants_transparent_window());
    let window = builder.build().map_err(failed)?;
    crate::browser::configure_webview(&window);
    #[cfg(target_os = "linux")]
    crate::native_player::install(&window, false);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{channel_target, is_clip_id};

    #[test]
    fn only_clip_ids_open_a_window() {
        assert!(is_clip_id("clip_01K9ABCDEF0123456789"));
        assert!(!is_clip_id("clip_short"));
        assert!(!is_clip_id("clip_01K9ABCDEF/../x"));
        assert!(!is_clip_id("01K9ABCDEF0123456789"));
        assert!(is_clip_id("twitch:TangentialBillowingJalapenoYee-ccA2oB1pEYh4CHWJ"));
        assert!(!is_clip_id("twitch:abc"));
        assert!(!is_clip_id("twitch:Slug/../x"));
        assert!(!is_clip_id("twitch:Slug&x=1"));
        assert!(is_clip_id("medal:2WRj40tpY_EU9"));
        assert!(!is_clip_id("medal:2WRj40tpY&x=1"));
    }

    #[test]
    fn channel_target_builds_mod_dashboard_for_kick_only() {
        assert_eq!(channel_target("nightowl", None, None, None, true).unwrap(), "nightowl/mod");
        assert!(channel_target("twitch:xqc", None, None, None, true).is_err());
        assert!(channel_target("../evil", None, None, None, true).is_err());
        assert_eq!(channel_target("nightowl", Some(42), Some(10), None, false).unwrap(), "nightowl/videos/42?t=10");
        assert_eq!(channel_target("nightowl", None, None, Some(5000), false).unwrap(), "nightowl?rewind=5000");
    }
}
