//! Blerp's sound page for a channel (blerp.com/x/<channel>) in a small window of its own, so a viewer can fire sounds
//! without a browser. One window; opening it for another channel moves it. It shares the app's web profile, so the
//! Blerp sign-in is kept between runs.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const BLERP_WINDOW: &str = "blerp";

/// The name in the channel's Blerp address: the one the partner gave, or the channel's. None for one that cannot be a name.
fn blerp_name(slug: &str, name: Option<&str>) -> Option<String> {
    let Some(name) = name else {
        // Kick's slug has `_` turned into `-`; Blerp (like kick.com's own pages) goes by the username.
        return Some(slug.replace('-', "_"));
    };
    let valid = (1..=50).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    valid.then(|| name.to_owned())
}

/// Opens the channel's Blerp page, or moves the open window to this channel and brings it up.
#[tauri::command]
pub async fn blerp_open(app: AppHandle, slug: String, name: Option<String>) -> AppResult<()> {
    if !crate::web_session::is_slug(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let name = blerp_name(&slug, name.as_deref()).ok_or_else(|| AppError::invalid_request("not a Blerp name"))?;
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open Blerp: {e}"));
    let url = Url::parse(&format!("https://blerp.com/x/{name}")).map_err(|e| AppError::invalid_request(e.to_string()))?;
    let title = format!("{name} — Blerp — SideKick");

    if let Some(window) = app.get_webview_window(BLERP_WINDOW) {
        window.navigate(url).map_err(failed)?;
        let _ = window.set_title(&title);
        let _ = window.unminimize();
        let _ = window.set_focus();
    } else {
        let popup_app = app.clone();
        let window = WebviewWindowBuilder::new(&app, BLERP_WINDOW, WebviewUrl::External(url))
            // Blerp's login link opens a new window; the sign-in redirects back (returnTo), so it belongs in this one.
            .on_new_window(move |target, _features| {
                if let Some(window) = popup_app.get_webview_window(BLERP_WINDOW) {
                    let _ = window.navigate(target);
                }
                NewWindowResponse::Deny
            })
            // Signing in with Kick passes through kick.com, which starts playing streams; only Blerp's own pages may sound.
            .on_page_load(|_window, _payload| {
                #[cfg(windows)]
                crate::web_session::set_muted(&_window, !is_blerp_site(_payload.url()));
            })
            .title(&title)
            .inner_size(460.0, 720.0)
            .min_inner_size(320.0, 400.0)
            .theme(Some(tauri::Theme::Dark))
            .additional_browser_args(&crate::browser::browser_args())
            .build()
            .map_err(failed)?;
        crate::browser::configure_webview(&window);
    }
    Ok(())
}

pub fn is_blerp_window(label: &str) -> bool {
    label == BLERP_WINDOW
}

/// Blerp's sign-in hops through other sites (Google, Discord, Twitch, Kick, ...), so this window may go to any https page.
/// It has no IPC: the capabilities name the app's own windows only.
pub fn is_blerp_url(url: &Url) -> bool {
    url.scheme() == "https" || url.as_str() == "about:blank"
}

#[cfg_attr(not(windows), allow(dead_code))]
fn is_blerp_site(url: &Url) -> bool {
    url.host_str().is_some_and(|host| host == "blerp.com" || host.ends_with(".blerp.com"))
}

/// Closes the Blerp window, if open.
pub fn close(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(BLERP_WINDOW) {
        let _ = window.close();
    }
}

#[cfg(test)]
mod tests {
    use super::{blerp_name, is_blerp_site, Url};

    #[test]
    fn a_partners_own_name_wins_and_is_checked() {
        assert_eq!(blerp_name("river-cat", None).as_deref(), Some("river_cat"));
        assert_eq!(blerp_name("river-cat", Some("River_Cat-2")).as_deref(), Some("River_Cat-2"));
        assert_eq!(blerp_name("river-cat", Some("../login")), None);
        assert_eq!(blerp_name("river-cat", Some("")), None);
        assert_eq!(blerp_name("river-cat", Some(&"a".repeat(51))), None);
    }

    #[test]
    fn only_blerps_own_pages_may_sound() {
        let sounds = |url: &str| is_blerp_site(&Url::parse(url).unwrap());
        assert!(sounds("https://blerp.com/x/someone"));
        assert!(sounds("https://api.blerp.com/auth/kick"));
        assert!(!sounds("https://kick.com/"));
        assert!(!sounds("https://id.kick.com/oauth/authorize?redirect_uri=https://blerp.com"));
        assert!(!sounds("https://notblerp.com/"));
    }
}
