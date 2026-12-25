//! Twitch's own pages in app windows, for what it gives apps no way to do: choosing chat badges, counting the stream the user watches
//! toward drops (a hidden page of it, signed in) and the drops inventory. The app's own sign-in (twitch.rs) is confirmed here too, so signing in
//! on twitch.tv once is enough for both.
//!
//! Helix cannot change badges, and Twitch's website API gives apps no account data (verified 2026-12-22: with a valid website
//! token it answers with nothing), so the user does it on twitch.tv itself. The windows share a profile of their own that keeps
//! the sign-in; the app never reads or stores it.

#[cfg(not(target_os = "linux"))]
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
#[cfg(not(target_os = "linux"))]
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager, Url, WebviewWindow};

use crate::error::{AppError, AppResult};

const CHAT: &str = "twitch-chat";
const INVENTORY: &str = "twitch-inventory";
/// Hidden, only while the user watches a stream with drops.
pub(crate) const STREAM: &str = "twitch-stream";
/// One window each: opening the inventory must not take the stream away.
const WINDOWS: [&str; 5] = [CHAT, INVENTORY, STREAM, READER, SIGN_IN];
/// Confirms the code of the app's own sign-in.
pub(crate) const SIGN_IN: &str = "twitch-sign-in";
/// Hidden, only while the inventory is read.
pub(crate) const READER: &str = "twitch-inventory-reader";
const INVENTORY_PATH: &str = "drops/inventory";
/// Kept between runs, unlike the sign-in windows' profiles.
pub(crate) const PROFILE_DIR: &str = "twitch-profile";
/// Left beside the profile from signing out until the profile is deleted, so one that was still locked then is not used again.
const FORGET_MARKER: &str = "twitch-profile.forget";
#[cfg(not(target_os = "linux"))]
const LOGIN_PATH: &str = "/login";
/// The page each window is for, by its label; asking for another channel changes it while the window is open.
#[cfg(not(target_os = "linux"))]
static TARGETS: Mutex<BTreeMap<&'static str, Url>> = Mutex::new(BTreeMap::new());
/// twitch.tv, its assets, and the puzzle its login may show.
const DOMAINS: [&str; 3] = ["twitch.tv", "twitchcdn.net", "arkoselabs.com"];

pub fn is_twitch_window(label: &str) -> bool {
    WINDOWS.contains(&label)
}

pub fn is_twitch_url(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    let Some(host) = url.host_str() else { return false };
    url.scheme() == "https" && DOMAINS.iter().any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

fn any_open(app: &AppHandle) -> bool {
    WINDOWS.iter().any(|label| app.get_webview_window(label).is_some())
}

/// Closes the windows and forgets their twitch.tv sign-in (called when the user signs out of Twitch, from the app window `from`).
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
    for window in WINDOWS.iter().filter_map(|label| app.get_webview_window(label)) {
        let _ = window.close();
    }
    if cfg!(target_os = "macos") {
        // An open page could store its cookies again.
        for _ in 0..20 {
            if !any_open(app) {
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
    show(&app, CHAT, &format!("popout/{}/chat", checked(&login)?), (480.0, 760.0)).await
}

/// Silent and in the lowest quality: the user watches and hears the app's own player.
#[cfg(not(target_os = "linux"))]
const STREAM_SCRIPT: &str = r#"(() => {
  if (location.hostname !== "player.twitch.tv") return;
  try {
    localStorage.setItem("video-muted", '{"default":true}');
    localStorage.setItem("video-quality", '{"default":"160p30"}');
  } catch {}
  const mute = (event) => {
    if (event.target instanceof HTMLMediaElement && !event.target.muted) event.target.muted = true;
  };
  document.addEventListener("play", mute, true);
  document.addEventListener("volumechange", mute, true);
  // Nobody sees this window, and drawing its picture took a whole CPU core.
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = "*, *::before, *::after { visibility: hidden !important; animation: none !important; transition: none !important }";
    document.head.append(style);
  });
})();"#;

#[derive(serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Collecting {
    /// Twitch's player plays, or the page has asked for something else since.
    Collecting,
    /// Twitch's player did not start; worth another try later.
    Failed,
    /// Nobody is signed in to twitch.tv in the app's windows.
    SignedOut,
    /// Twitch plays nothing until the user has confirmed its content warning, whose lines these are.
    Warning(Vec<String>),
}

/// The channel the page last asked for.
#[cfg(not(target_os = "linux"))]
static COLLECTED: Mutex<Option<String>> = Mutex::new(None);

/// Keeps the channel the user is watching open on twitch.tv in a hidden window too, signed in, so Twitch counts the watching toward
/// drops: it does not see the app's own player. None closes it.
/// `confirmed`: the user has confirmed that channel's content warning in the app, so it is confirmed on the page too.
#[tauri::command]
pub async fn collect_twitch_drops(app: AppHandle, login: Option<String>, confirmed: bool) -> AppResult<Collecting> {
    #[cfg(target_os = "linux")]
    {
        let _ = (app, login, confirmed);
        Ok(Collecting::SignedOut)
    }
    #[cfg(not(target_os = "linux"))]
    {
        /// One change at a time: the window has one label.
        static CHANGING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        if let Some(login) = &login {
            checked(login)?;
        }
        *COLLECTED.lock().unwrap() = login.clone();
        let _turn = CHANGING.lock().await;
        // Asked for something else while waiting: that call sees to it.
        if *COLLECTED.lock().unwrap() != login {
            return Ok(Collecting::Collecting);
        }
        match login {
            Some(login) => collect(&app, &login, confirmed).await,
            None => {
                close_collector(&app).await;
                Ok(Collecting::Collecting)
            }
        }
    }
}

#[cfg(not(target_os = "linux"))]
async fn collect(app: &AppHandle, login: &str, confirmed: bool) -> AppResult<Collecting> {
    let failed = |e: tauri::Error| AppError::Network { message: format!("could not collect Twitch drops: {e}") };
    let window = match app.get_webview_window(STREAM) {
        Some(window) => window,
        None => match hidden(app, STREAM, STREAM_SCRIPT).map_err(failed)? {
            Some(window) => window,
            None => return Ok(Collecting::SignedOut),
        },
    };
    let signed_in = crate::web_session::window_cookie(&window, "auth-token", "twitch.tv").await;
    if !matches!(signed_in, Ok(Some(_))) {
        close_collector(app).await;
        return signed_in.map(|_| Collecting::SignedOut);
    }
    window.navigate(player_url(login)).map_err(failed)?;
    let page = player_state(&window, login, confirmed).await;
    if !wanted(login) {
        // Whoever asked for something else opens its own; after the main window closed, nobody does.
        close_collector(app).await;
        return Ok(Collecting::Collecting);
    }
    match page {
        Page::Plays => {
            log::info!("twitch drops: collecting");
            Ok(Collecting::Collecting)
        }
        Page::Warning(lines) => {
            log::info!("twitch drops: content warning");
            close_collector(app).await;
            Ok(Collecting::Warning(lines))
        }
        Page::Silent => {
            log::warn!("twitch drops: the player did not start");
            close_collector(app).await;
            Ok(Collecting::Failed)
        }
    }
}

/// Whether `login` is still the channel to collect for.
#[cfg(not(target_os = "linux"))]
fn wanted(login: &str) -> bool {
    COLLECTED.lock().unwrap().as_deref() == Some(login)
}

#[cfg(not(target_os = "linux"))]
enum Page {
    Plays,
    /// Twitch's content warning, which the user has not confirmed.
    Warning(Vec<String>),
    /// Neither within the time, or the user went elsewhere.
    Silent,
}

/// Waits for the player to play or to stand behind Twitch's content warning, which it confirms if the user did.
#[cfg(not(target_os = "linux"))]
async fn player_state(window: &WebviewWindow, login: &str, confirmed: bool) -> Page {
    // The line with the link to Twitch's settings is left out: it says nothing about the content.
    const STATE: &str = r#"(() => {
      if (document.querySelector("video")?.currentTime > 1) return "plays";
      const gate = document.querySelector('[data-a-target="content-classification-gate-overlay"]');
      return gate && [...gate.querySelectorAll("p")].filter((line) => !line.querySelector("a")).map((line) => line.textContent.trim());
    })()"#;
    const CONFIRM: &str = r#"document.querySelector('[data-a-target="content-classification-gate-overlay-start-watching-button"]')?.click()"#;
    let mut warned = 0;
    let mut last = None;
    for _ in 0..30 {
        tokio::time::sleep(Duration::from_secs(1)).await;
        if !wanted(login) {
            return Page::Silent;
        }
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel();
        let asked = window.eval_with_callback(STATE, move |json| {
            let _ = sender.send(json);
        });
        if asked.is_err() {
            return Page::Silent;
        }
        let answer = tokio::time::timeout(Duration::from_secs(2), receiver.recv()).await.ok().flatten().unwrap_or_default();
        if answer == r#""plays""# {
            return Page::Plays;
        }
        last = serde_json::from_str::<Vec<String>>(&answer).ok();
        if last.is_none() {
            continue;
        }
        if confirmed {
            let _ = window.eval(CONFIRM);
            continue;
        }
        // It may show for a moment before the player knows the user's settings.
        warned += 1;
        if warned == 4 {
            break;
        }
    }
    last.map_or(Page::Silent, Page::Warning)
}

/// Twitch's popout player: the whole channel page, with its chat, costs several times as much.
#[cfg(not(target_os = "linux"))]
fn player_url(login: &str) -> Url {
    Url::parse(&format!("https://player.twitch.tv/?channel={login}&muted=true&parent=twitch.tv&player=popout")).expect("a login is URL-safe")
}

/// Closes the hidden stream; the next one needs the label free.
#[cfg(not(target_os = "linux"))]
async fn close_collector(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(STREAM) {
        let _ = window.close();
        log::info!("twitch drops: stopped");
    }
    wait_closed(app, STREAM).await;
}

/// The main window is gone: nobody watches any more, and a hidden window would keep the app running.
pub fn stop_collecting(app: &AppHandle) {
    // A request still waiting or running must not open it again.
    #[cfg(not(target_os = "linux"))]
    {
        *COLLECTED.lock().unwrap() = None;
    }
    if let Some(window) = app.get_webview_window(STREAM) {
        let _ = window.close();
    }
}

#[cfg(not(target_os = "linux"))]
async fn wait_closed(app: &AppHandle, label: &str) {
    for _ in 0..20 {
        if app.get_webview_window(label).is_none() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// An empty hidden window with the shared sign-in; None when nobody ever signed in there or the user signed out.
#[cfg(not(target_os = "linux"))]
fn hidden(app: &AppHandle, label: &str, script: &str) -> tauri::Result<Option<WebviewWindow>> {
    use tauri::webview::NewWindowResponse;
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let data = app.path().app_local_data_dir()?;
    // macOS keeps no folder of its own for it.
    if !forget_signed_out_profile(&data) || (cfg!(windows) && !data.join(PROFILE_DIR).exists()) {
        return Ok(None);
    }
    WebviewWindowBuilder::new(app, label, WebviewUrl::External(Url::parse("about:blank").expect("static URL is valid")))
        .title("Twitch — SideKick")
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .data_directory(data.join(PROFILE_DIR))
        .initialization_script(script)
        .additional_browser_args(&crate::browser::browser_args())
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .build()
        .map(Some)
}

/// Shows the page where the user confirms the app's sign-in (`verification_uri` of the device flow). Resolves once it is closed.
#[tauri::command]
pub async fn open_twitch_sign_in(app: AppHandle, uri: String) -> AppResult<()> {
    let path = activation_path(&uri).ok_or_else(|| AppError::invalid_request("not Twitch's activation page"))?;
    show(&app, SIGN_IN, &path, (520.0, 800.0)).await
}

fn activation_path(uri: &str) -> Option<String> {
    let url = Url::parse(uri).ok()?;
    let expected = url.scheme() == "https" && url.host_str() == Some("www.twitch.tv") && url.path() == "/activate";
    expected.then(|| format!("activate?{}", url.query().unwrap_or_default()))
}

#[tauri::command]
pub async fn close_twitch_sign_in(app: AppHandle) {
    if let Some(window) = app.get_webview_window(SIGN_IN) {
        let _ = window.close();
    }
}

/// The user's drops: progress and claiming.
#[tauri::command]
pub async fn open_twitch_inventory(app: AppHandle) -> AppResult<()> {
    show(&app, INVENTORY, INVENTORY_PATH, (1100.0, 800.0)).await
}

/// Keeps the inventory out of the answers twitch.tv's own page asks for. It sends nothing itself and sees no sign-in.
#[cfg(not(target_os = "linux"))]
const READER_SCRIPT: &str = r#"(() => {
  if (location.hostname !== "www.twitch.tv") return;
  const original = window.fetch;
  window.fetch = async function (...args) {
    const response = await original.apply(this, args);
    try {
      if (new URL(response.url).hostname === "gql.twitch.tv") {
        response.clone().json().then((body) => {
          for (const answer of Array.isArray(body) ? body : [body]) {
            const inventory = answer?.data?.currentUser?.inventory;
            if (inventory && "dropCampaignsInProgress" in inventory) {
              window.__sidekickInventory = { dropCampaignsInProgress: inventory.dropCampaignsInProgress };
            }
          }
        }, () => {});
      }
    } catch {}
    return response;
  };
})();"#;

/// The user's drops in progress, as twitch.tv's inventory page got them: the page opens in a hidden window with the shared sign-in.
/// None when nobody is signed in to twitch.tv there.
#[tauri::command]
pub async fn read_twitch_inventory(app: AppHandle) -> AppResult<Option<serde_json::Value>> {
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        Ok(None)
    }
    #[cfg(not(target_os = "linux"))]
    read_inventory(&app).await
}

#[cfg(not(target_os = "linux"))]
async fn read_inventory(app: &AppHandle) -> AppResult<Option<serde_json::Value>> {
    /// One read at a time: the window has one label.
    static READING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _turn = READING.lock().await;

    let failed = |e: tauri::Error| AppError::Network { message: format!("could not read the Twitch inventory: {e}") };
    let Some(window) = hidden(app, READER, READER_SCRIPT).map_err(failed)? else { return Ok(None) };
    let result = read_from(app, &window).await;
    let _ = window.close();
    // The next read needs the label free.
    wait_closed(app, READER).await;
    match &result {
        Ok(found) => log::info!("twitch inventory: {}", if found.is_some() { "read" } else { "not signed in" }),
        Err(e) => log::warn!("twitch inventory: {e}"),
    }
    result
}

#[cfg(not(target_os = "linux"))]
async fn read_from(app: &AppHandle, window: &WebviewWindow) -> AppResult<Option<serde_json::Value>> {
    let failed = |e: tauri::Error| AppError::Network { message: format!("could not read the Twitch inventory: {e}") };
    if crate::web_session::window_cookie(window, "auth-token", "twitch.tv").await?.is_none() {
        return Ok(None);
    }
    window
        .navigate(Url::parse(&format!("https://www.twitch.tv/{INVENTORY_PATH}")).expect("static URL is valid"))
        .map_err(failed)?;
    let started = std::time::Instant::now();
    while started.elapsed() < Duration::from_secs(30) && app.get_webview_window(READER).is_some() {
        tokio::time::sleep(crate::web_session::POLL_INTERVAL).await;
        // The sign-in ran out.
        if window.url().is_ok_and(|url| url.path() == LOGIN_PATH) {
            return Ok(None);
        }
        let (sender, mut receiver) = tokio::sync::mpsc::unbounded_channel();
        window
            .eval_with_callback("window.__sidekickInventory ?? null", move |json| {
                let _ = sender.send(json);
            })
            .map_err(failed)?;
        let answer = tokio::time::timeout(Duration::from_secs(2), receiver.recv()).await.ok().flatten();
        if let Some(value @ serde_json::Value::Object(_)) = answer.and_then(|json| serde_json::from_str(&json).ok()) {
            return Ok(Some(value));
        }
    }
    Err(AppError::Network { message: "twitch.tv did not show the inventory in time".into() })
}

fn checked(login: &str) -> AppResult<&str> {
    if crate::twitch::valid_login(login) {
        Ok(login)
    } else {
        Err(AppError::invalid_request("not a Twitch login"))
    }
}

#[cfg(target_os = "linux")]
async fn show(_app: &AppHandle, _label: &'static str, _path: &str, _size: (f64, f64)) -> AppResult<()> {
    Err(AppError::invalid_request("not available on Linux"))
}

/// Opens `path` of twitch.tv in the window `label`.
#[cfg(not(target_os = "linux"))]
async fn show(app: &AppHandle, label: &'static str, path: &str, size: (f64, f64)) -> AppResult<()> {
    use tauri::webview::NewWindowResponse;
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let failed = |e: tauri::Error| AppError::AuthFailed { message: format!("could not open the Twitch window: {e}") };
    let target = Url::parse(&format!("https://www.twitch.tv/{path}")).expect("a fixed path or a login is URL-safe");
    TARGETS.lock().unwrap().insert(label, target.clone());
    if let Some(window) = app.get_webview_window(label) {
        // During the login only the target changes; `follow_sign_in` goes there afterwards.
        if window.url().map_or(true, |url| url.path() != LOGIN_PATH) {
            window.navigate(target).map_err(failed)?;
        }
        let _ = window.set_focus();
        while app.get_webview_window(label).is_some() {
            tokio::time::sleep(crate::web_session::POLL_INTERVAL).await;
        }
        return Ok(());
    }
    let data = app.path().app_local_data_dir().map_err(failed)?;
    if !forget_signed_out_profile(&data) {
        return Err(AppError::AuthFailed { message: "the signed-out Twitch profile is still in use".into() });
    }
    let profile = data.join(PROFILE_DIR);
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(target))
        .title("Twitch — SideKick")
        .inner_size(size.0, size.1)
        .center()
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(14, 14, 16, 255))
        .data_directory(profile)
        .additional_browser_args(&crate::browser::browser_args())
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .build()
        .map_err(failed)?;
    crate::browser::configure_webview(&window);

    follow_sign_in(app, label).await;
    crate::web_session::focus_main(app);
    Ok(())
}

/// Whether the page was left by a click on it (confirming the code goes on to another page at once) and not by the login's own late
/// step, which only ever goes to the home page. Sending the window back then would undo the click.
#[cfg(not(target_os = "linux"))]
fn left_by_user(path: &str) -> bool {
    path != "/" && path != LOGIN_PATH
}

/// Sends the window to twitch.tv's login when nobody is signed in, and back to its page afterwards. Returns once the window is closed.
#[cfg(not(target_os = "linux"))]
async fn follow_sign_in(app: &AppHandle, label: &'static str) {
    use std::time::Instant;

    let mut asked_to_sign_in = false;
    let mut there = false;
    // When to send the window to its page at the latest, once signed in.
    let mut go_at: Option<Instant> = None;
    let mut sent = false;
    let mut arrived: Option<Instant> = None;
    while let Some(window) = app.get_webview_window(label) {
        if !there {
            // Only whether the cookie is there. An error means the window is closing; the next round finds it gone.
            match crate::web_session::window_cookie(&window, "auth-token", "twitch.tv").await {
                Ok(Some(_)) if !asked_to_sign_in => there = true,
                Ok(Some(_)) => {
                    let Some(target) = TARGETS.lock().unwrap().get(label).cloned() else { return };
                    let path = window.url().map(|url| url.path().to_owned()).unwrap_or_default();
                    // The login goes to the home page on its own a moment after the cookie appears, which would undo going to the
                    // page right away: wait until it left, or a few seconds if it does not.
                    let due = *go_at.get_or_insert_with(|| Instant::now() + Duration::from_secs(5));
                    if path == target.path() {
                        // Done only once it stayed there: the login's own step to the home page may still come after.
                        if arrived.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(3) {
                            there = true;
                            log::info!("{label}: signed in, showing its page");
                        }
                    } else if arrived.is_some() && left_by_user(&path) {
                        there = true;
                    } else if arrived.take().is_some() || (path != LOGIN_PATH && !sent) || Instant::now() >= due {
                        sent = true;
                        let _ = window.navigate(target);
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
    fn every_window_is_held_to_twitch() {
        assert!(WINDOWS.into_iter().all(is_twitch_window));
        assert!(!is_twitch_window("main"));
        assert!(checked("../login").is_err());
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn confirming_the_code_is_not_undone_but_the_logins_step_home_is() {
        assert!(left_by_user("/oauth2/authorize"));
        assert!(!left_by_user("/"));
        assert!(!left_by_user(LOGIN_PATH));
    }

    #[test]
    fn only_twitchs_activation_page_opens_to_sign_in() {
        let path = |uri: &str| activation_path(uri);
        assert_eq!(path("https://www.twitch.tv/activate?public=true&device-code=ABCD").as_deref(), Some("activate?public=true&device-code=ABCD"));
        assert_eq!(path("https://www.twitch.tv/other?device-code=ABCD"), None);
        assert_eq!(path("https://evil.tv/activate"), None);
        assert_eq!(path("http://www.twitch.tv/activate"), None);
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
