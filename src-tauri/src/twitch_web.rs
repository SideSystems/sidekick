//! Twitch's own chat page in an app window, only to choose the user's chat badges.
//!
//! Helix cannot change badges, and Twitch's website API gives apps no account data (verified 2026-12-22: with a valid website
//! token it answers with nothing), so the user picks them on twitch.tv itself. The window has a profile of its own that keeps
//! the sign-in; the app never reads or stores it.

use std::fs;
use std::path::Path;
#[cfg(not(target_os = "linux"))]
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager, Url, WebviewWindow};

use crate::error::{AppError, AppResult};

const WINDOW: &str = "twitch-chat";
/// Kept between runs, unlike the sign-in windows' profiles.
pub(crate) const PROFILE_DIR: &str = "twitch-profile";
/// Left beside the profile from signing out until the profile is deleted, so one that was still locked then is not used again.
const FORGET_MARKER: &str = "twitch-profile.forget";
#[cfg(not(target_os = "linux"))]
const LOGIN_PATH: &str = "/login";
/// The chat the window is for; choosing badges in another channel changes it while the window is open.
#[cfg(not(target_os = "linux"))]
static CHAT: Mutex<Option<Url>> = Mutex::new(None);
/// twitch.tv, its assets, and the puzzle its login may show.
const DOMAINS: [&str; 3] = ["twitch.tv", "twitchcdn.net", "arkoselabs.com"];

pub fn is_twitch_window(label: &str) -> bool {
    label == WINDOW
}

pub fn is_twitch_url(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    let Some(host) = url.host_str() else { return false };
    url.scheme() == "https" && DOMAINS.iter().any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

/// Closes the window and forgets its twitch.tv sign-in (called when the user signs out of Twitch, from the app window `from`).
pub async fn sign_out(app: &AppHandle, from: &WebviewWindow) {
    if cfg!(target_os = "linux") {
        return;
    }
    let data = app.path().app_local_data_dir().ok();
    if let Some(data) = &data {
        if data.join(PROFILE_DIR).exists() {
            if let Err(e) = fs::write(data.join(FORGET_MARKER), b"") {
                log::warn!("twitch window: could not mark its profile for deletion: {e}");
            }
        }
    }
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.close();
    }
    if cfg!(target_os = "macos") {
        // An open page could store its cookies again.
        for _ in 0..20 {
            if app.get_webview_window(WINDOW).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        forget_cookies(from);
    }
    let Some(data) = data else { return };
    tauri::async_runtime::spawn(async move {
        for delay_ms in [400_u64, 1_200, 2_500] {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            if forget_signed_out_profile(&data) {
                return;
            }
        }
        log::warn!("twitch window: its profile is still locked; it goes before the window opens again or on the next start");
    });
}

/// macOS keeps every window's cookies in one store, whatever `data_directory` says, so only Twitch's are taken out of it.
fn forget_cookies(window: &WebviewWindow) {
    let cookies = match window.cookies() {
        Ok(cookies) => cookies,
        Err(e) => return log::warn!("twitch window: could not read cookies to delete: {e}"),
    };
    for cookie in cookies {
        let domain = cookie.domain().unwrap_or_default().trim_start_matches('.');
        if domain == "twitch.tv" || domain.ends_with(".twitch.tv") {
            if let Err(e) = window.delete_cookie(cookie) {
                log::warn!("twitch window: could not delete a cookie: {e}");
            }
        }
    }
}

/// Deletes the profile if the user signed out of it. False when it is still there (locked).
pub fn forget_signed_out_profile(local_data_dir: &Path) -> bool {
    let marker = local_data_dir.join(FORGET_MARKER);
    if !marker.exists() {
        return true;
    }
    let profile = local_data_dir.join(PROFILE_DIR);
    if profile.exists() && fs::remove_dir_all(&profile).is_err() {
        return false;
    }
    fs::remove_file(&marker).is_ok()
}

/// Shows the channel's chat on twitch.tv, after its login when needed, and resolves once the user closes the window. Not on
/// Linux, as with the kick.com windows.
#[tauri::command]
pub async fn open_twitch_chat(app: AppHandle, login: String) -> AppResult<()> {
    if !crate::twitch::valid_login(&login) {
        return Err(AppError::invalid_request("not a Twitch login"));
    }
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        Err(AppError::invalid_request("not available on Linux"))
    }
    #[cfg(not(target_os = "linux"))]
    show_chat(&app, &login).await
}

#[cfg(not(target_os = "linux"))]
async fn show_chat(app: &AppHandle, login: &str) -> AppResult<()> {
    use tauri::webview::NewWindowResponse;
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let failed = |e: tauri::Error| AppError::AuthFailed { message: format!("could not open the Twitch window: {e}") };
    let chat = Url::parse(&format!("https://www.twitch.tv/popout/{login}/chat")).expect("a login is URL-safe");
    *CHAT.lock().unwrap() = Some(chat.clone());
    if let Some(window) = app.get_webview_window(WINDOW) {
        // During the login only the target changes; `follow_sign_in` goes there afterwards.
        if window.url().map_or(true, |url| url.path() != LOGIN_PATH) {
            window.navigate(chat).map_err(failed)?;
        }
        let _ = window.set_focus();
        while app.get_webview_window(WINDOW).is_some() {
            tokio::time::sleep(crate::web_session::POLL_INTERVAL).await;
        }
        return Ok(());
    }
    let data = app.path().app_local_data_dir().map_err(failed)?;
    if !forget_signed_out_profile(&data) {
        return Err(AppError::AuthFailed { message: "the signed-out Twitch profile is still in use".into() });
    }
    let profile = data.join(PROFILE_DIR);
    let window = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::External(chat))
        .title("Twitch — SideKick")
        .inner_size(480.0, 760.0)
        .center()
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(14, 14, 16, 255))
        .data_directory(profile)
        .additional_browser_args(&crate::browser::browser_args())
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .build()
        .map_err(failed)?;
    crate::browser::configure_webview(&window);

    follow_sign_in(app).await;
    crate::web_session::focus_main(app);
    Ok(())
}

/// Sends the window to twitch.tv's login when nobody is signed in, and back to the chat afterwards. Returns once the window is closed.
#[cfg(not(target_os = "linux"))]
async fn follow_sign_in(app: &AppHandle) {
    use std::time::Instant;

    let mut asked_to_sign_in = false;
    let mut in_chat = false;
    // When to send the window to the chat at the latest, once signed in.
    let mut go_at: Option<Instant> = None;
    let mut sent = false;
    let mut arrived: Option<Instant> = None;
    while let Some(window) = app.get_webview_window(WINDOW) {
        if !in_chat {
            // Only whether the cookie is there. An error means the window is closing; the next round finds it gone.
            match crate::web_session::window_cookie(&window, "auth-token", "twitch.tv").await {
                Ok(Some(_)) if !asked_to_sign_in => in_chat = true,
                Ok(Some(_)) => {
                    let Some(chat) = CHAT.lock().unwrap().clone() else { return };
                    let path = window.url().map(|url| url.path().to_owned()).unwrap_or_default();
                    // The login goes to the home page on its own a moment after the cookie appears, which would undo going to the
                    // chat right away: wait until it left, or a few seconds if it does not.
                    let due = *go_at.get_or_insert_with(|| Instant::now() + Duration::from_secs(5));
                    if path == chat.path() {
                        // Done only once it stayed there: the login's own step to the home page may still come after.
                        if arrived.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(3) {
                            in_chat = true;
                            log::info!("twitch window: signed in, showing the chat");
                        }
                    } else if arrived.take().is_some() || (path != LOGIN_PATH && !sent) || Instant::now() >= due {
                        sent = true;
                        let _ = window.navigate(chat);
                        // Checked again after this, in case the page still went elsewhere.
                        go_at = Some(Instant::now() + Duration::from_secs(4));
                    }
                }
                Ok(None) if !asked_to_sign_in => {
                    asked_to_sign_in = true;
                    let _ = window.navigate(Url::parse(&format!("https://www.twitch.tv{LOGIN_PATH}")).expect("static URL is valid"));
                }
                _ => {}
            }
        }
        tokio::time::sleep(crate::web_session::POLL_INTERVAL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_signed_out_profile_is_deleted() {
        let root = std::env::temp_dir().join(format!("sidekick-twitch-profile-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join(PROFILE_DIR)).unwrap();

        assert!(forget_signed_out_profile(&root));
        assert!(root.join(PROFILE_DIR).exists());

        fs::write(root.join(FORGET_MARKER), b"").unwrap();
        assert!(forget_signed_out_profile(&root));
        assert!(!root.join(PROFILE_DIR).exists());
        assert!(!root.join(FORGET_MARKER).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_window_stays_on_twitch() {
        let allowed = |url: &str| is_twitch_url(&Url::parse(url).unwrap());
        assert!(allowed("https://www.twitch.tv/popout/twitch/chat"));
        assert!(allowed("https://passport.twitch.tv/x"));
        assert!(allowed("about:blank"));
        assert!(!allowed("http://www.twitch.tv/login"));
        assert!(!allowed("https://eviltwitch.tv/"));
        assert!(!allowed("https://twitch.tv.evil.net/"));
        assert!(!allowed("https://kick.com/"));
    }
}
