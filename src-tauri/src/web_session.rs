//! Website session for kick.com (UNDOCUMENTED API).
//!
//! Kick's website API (`kick.com/api/v2/...`) rejects OAuth tokens — verified
//! 2026-10-05: the same token that works on api.kick.com gets 401 there. The
//! follow list and follow/unfollow only exist on that API, so the user signs in
//! to kick.com in a dedicated window and we keep the resulting session token.
//!
//! - The login window is InPrivate: kick.com cookies never persist in the
//!   app's WebView profile, and it has no IPC capabilities (remote origin).
//! - Only the `session_token` value is kept, in Credential Manager. It grants
//!   full account access, so it never reaches the app's WebView. The one place
//!   it's handed back is a kick.com page window (subscribe/gift): an InPrivate
//!   window showing kick.com itself, with no IPC, as if signed in there.

#[cfg(any(not(target_os = "linux"), test))]
use std::fs;
#[cfg(any(not(target_os = "linux"), test))]
use std::path::Path;
#[cfg(not(target_os = "linux"))]
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
#[cfg(not(target_os = "linux"))]
use std::time::Instant;

#[cfg(not(target_os = "linux"))]
use percent_encoding::percent_decode_str;
use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, Wry};

use crate::error::{AppError, AppResult};
use crate::{secrets, AppState};

pub const LOGIN_WINDOW: &str = "kick-login";
const LOGIN_POPUP_PREFIX: &str = "kick-login-popup-";

/// Windows that belong to the kick.com sign-in flow (the login page and its popups).
pub fn is_login_window(label: &str) -> bool {
    label == LOGIN_WINDOW || label.starts_with(LOGIN_POPUP_PREFIX)
}

/// Domains a Google or Apple sign-in passes through (Apple: `appleid.apple.com`). After Google's 2-step verification it
/// sets its cookies via `accounts.youtube.com` and regional `accounts.google.<tld>`.
const LOGIN_DOMAINS: [&str; 6] = ["kick.com", "google.com", "gstatic.com", "googleusercontent.com", "youtube.com", "apple.com"];

/// `google.cz`, `google.co.uk`, `google.com.br` — but not `google.evil.com`.
fn is_regional_google(host: &str) -> bool {
    let labels: Vec<&str> = host.split('.').collect();
    let Some(index) = labels.iter().position(|label| *label == "google") else { return false };
    let suffix = &labels[index + 1..];
    (1..=2).contains(&suffix.len())
        && suffix.iter().all(|label| (2..=3).contains(&label.len()) && label.chars().all(|c| c.is_ascii_lowercase()))
}

/// Where the sign-in windows may navigate: kick.com and Google's and Apple's sign-in pages.
pub fn is_login_url(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    // The OAuth redirect back to our loopback listener.
    if url.scheme() == "http" && url.host_str() == Some("localhost") && url.port() == Some(crate::auth::REDIRECT_PORT) {
        return true;
    }
    let Some(host) = url.host_str() else { return false };
    let allowed = LOGIN_DOMAINS.iter().any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
        || is_regional_google(host);
    url.scheme() == "https" && allowed
}
pub(crate) const LOGIN_URL: &str = "https://kick.com/";
pub(crate) const SESSION_COOKIE: &str = "session_token";
/// Cheap authenticated endpoint used to prove a session works.
const PROBE_URL: &str = "https://kick.com/api/v2/channels/followed";
pub(crate) const POLL_INTERVAL: Duration = Duration::from_millis(400);
/// Opens the login form straight away, hides the rest of kick.com and labels the two steps.
#[cfg(not(target_os = "linux"))]
const LOGIN_SCRIPT: &str = include_str!("login_window.js");
pub(crate) const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(10 * 60);

/// The HTTP status an authenticated request with `token` gets.
async fn probe(http: &reqwest::Client, url: &str, token: &str) -> AppResult<u16> {
    Ok(http.get(url).bearer_auth(token).header("Accept", "application/json").send().await?.status().as_u16())
}

/// `Ok(true)` if Kick accepts the token, `Ok(false)` on 401/403.
async fn session_works(http: &reqwest::Client, token: &str) -> AppResult<bool> {
    match probe(http, PROBE_URL, token).await? {
        200..=299 => Ok(true),
        401 | 403 => Ok(false),
        status => Err(AppError::Http { status, detail: None }),
    }
}

/// Stores `token` as the website session if Kick accepts it: `Ok(true)` once
/// stored, `Ok(false)` when Kick rejects it (a guest session cookie exists
/// before login, so a rejected token means "not signed in yet", not an error).
/// Both sign-in flows end their kick.com step here.
pub(crate) async fn store_session(state: &AppState, token: &str) -> AppResult<bool> {
    if !session_works(&state.http, token).await? {
        return Ok(false);
    }
    let _write = SESSION_WRITE.lock().expect("lock poisoned");
    let previous = secrets::web_session()?;
    secrets::save_web_session(token)?;
    *STORED_BY_SIGN_IN.lock().expect("lock poisoned") = Some(StoredSession { token: token.to_owned(), previous });
    Ok(true)
}

/// The website session a sign-in stored, and the one it replaced.
struct StoredSession {
    token: String,
    previous: Option<String>,
}

/// Set from the kick.com step until the sign-in ends: the authorization after it can still fail.
static STORED_BY_SIGN_IN: std::sync::Mutex<Option<StoredSession>> = std::sync::Mutex::new(None);

/// One sign-in at a time: `STORED_BY_SIGN_IN` belongs to the one that runs.
static SIGNING_IN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
/// Held while the stored session is compared and written, so nothing changes it in between.
static SESSION_WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Puts `new` (`None`: no session) in place of the stored session if that still is `expected`; otherwise something else has
/// ended or replaced it, and it stays.
fn replace_session(expected: &str, new: Option<&str>) -> AppResult<bool> {
    let _write = SESSION_WRITE.lock().expect("lock poisoned");
    if secrets::web_session()?.as_deref() != Some(expected) {
        return Ok(false);
    }
    match new {
        Some(token) => secrets::save_web_session(token)?,
        None => secrets::clear_web_session()?,
    }
    Ok(true)
}

/// One 401 may be a hiccup on Kick's side: wait this long before asking again.
const RECHECK_DELAY: Duration = Duration::from_secs(1);
/// A session found working is not checked again for this long, so a route that always answers 401 costs no extra requests.
const RECHECK_INTERVAL: Duration = Duration::from_secs(30);
/// When the session was last found working after a 401. Held during the check: requests that failed together share one.
static LAST_RECHECK: tokio::sync::Mutex<Option<std::time::Instant>> = tokio::sync::Mutex::const_new(None);

/// Whether Kick refuses the token here too. Only a 401 counts: a 403, 429, 5xx or no answer says nothing about the session.
async fn refused_again(http: &reqwest::Client, url: &str, token: &str) -> bool {
    matches!(probe(http, url, token).await, Ok(401))
}

/// The error for a request that got 401 with the website session `token`. Ends the session only when a second request is
/// refused as well. `request` is for the log.
pub(crate) async fn unauthorized_error(http: &reqwest::Client, token: &str, request: &str) -> AppResult<AppError> {
    let still_signed_in = AppError::Http { status: 401, detail: None };
    let mut last_recheck = LAST_RECHECK.lock().await;
    match secrets::web_session()? {
        None => return Ok(AppError::WebSessionRequired),
        // Signed in again meanwhile: the old token says nothing about the new one.
        Some(current) if current != token => return Ok(still_signed_in),
        Some(_) => {}
    }
    if last_recheck.is_some_and(|at| at.elapsed() < RECHECK_INTERVAL) {
        return Ok(still_signed_in);
    }
    tokio::time::sleep(RECHECK_DELAY).await;
    if !refused_again(http, PROBE_URL, token).await {
        log::warn!("kick.com answered 401 to {request}, but not to the check: keeping the session");
        *last_recheck = Some(std::time::Instant::now());
        return Ok(still_signed_in);
    }
    if replace_session(token, None)? {
        log::warn!("kick.com session ended: 401 to {request} and to the check");
    } else if secrets::web_session()?.is_some() {
        // Signed in again during the check.
        return Ok(still_signed_in);
    }
    Ok(AppError::WebSessionRequired)
}

#[cfg(not(target_os = "linux"))]
pub(crate) async fn window_cookie(window: &tauri::WebviewWindow, name: &str, domain: &str) -> AppResult<Option<String>> {
    Ok(window_cookies(window)
        .await?
        .into_iter()
        .find(|c| c.name == name && c.domain.trim_start_matches('.') == domain)
        .map(|c| percent_decode_str(&c.value).decode_utf8_lossy().into_owned())
        .filter(|v| !v.is_empty()))
}

#[cfg(not(target_os = "linux"))]
struct WindowCookie {
    name: String,
    domain: String,
    value: String,
}

/// Every cookie of the window's session. Asks WebView2 itself: Tauri's `cookies()` holds the main thread until WebView2 answers,
/// and an answer that never came froze every window of the app (2026-12-22, twitch.tv's sign-in).
#[cfg(windows)]
async fn window_cookies(window: &tauri::WebviewWindow) -> AppResult<Vec<WindowCookie>> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_2;
    use webview2_com::{take_pwstr, GetCookiesCompletedHandler};
    use windows::core::{Interface, PCWSTR, PWSTR};

    let failed = |what: &str| AppError::AuthFailed { message: format!("could not read cookies: {what}") };
    let (done, result) = tokio::sync::oneshot::channel::<windows::core::Result<Vec<WindowCookie>>>();
    window
        .with_webview(move |platform| {
            // Runs on the main thread, only to ask; the answer comes to the handler later.
            let started = (|| -> windows::core::Result<()> {
                unsafe {
                    let manager = platform.controller().CoreWebView2()?.cast::<ICoreWebView2_2>()?.CookieManager()?;
                    let handler = GetCookiesCompletedHandler::create(Box::new(move |outcome, list| {
                        let read = (|| {
                            outcome?;
                            let mut cookies = Vec::new();
                            let Some(list) = list else { return Ok(cookies) };
                            let mut count = 0;
                            list.Count(&mut count)?;
                            for index in 0..count {
                                let cookie = list.GetValueAtIndex(index)?;
                                let (mut name, mut domain, mut value) = (PWSTR::null(), PWSTR::null(), PWSTR::null());
                                cookie.Name(&mut name)?;
                                let name = take_pwstr(name);
                                cookie.Domain(&mut domain)?;
                                let domain = take_pwstr(domain);
                                cookie.Value(&mut value)?;
                                cookies.push(WindowCookie { name, domain, value: take_pwstr(value) });
                            }
                            Ok(cookies)
                        })();
                        let _ = done.send(read);
                        Ok(())
                    }));
                    manager.GetCookies(PCWSTR::null(), &handler)
                }
            })();
            if let Err(error) = started {
                log::warn!("sign-in: could not ask for cookies: {}", error.message());
            }
        })
        .map_err(|_| failed("no webview"))?;
    // The answer takes milliseconds; one that is lost is asked for again soon rather than waited for.
    tokio::time::timeout(Duration::from_secs(1), result)
        .await
        .map_err(|_| failed("timed out"))?
        .map_err(|_| failed("window closed"))?
        .map_err(|e| failed(&e.message()))
}

#[cfg(target_os = "macos")]
async fn window_cookies(window: &tauri::WebviewWindow) -> AppResult<Vec<WindowCookie>> {
    // Not `cookies_for_url`: it panics when the window closes during the call, which ends the whole app in a release build.
    let cookies = window.cookies().map_err(|e| AppError::AuthFailed { message: format!("could not read cookies: {e}") })?;
    Ok(cookies
        .iter()
        .map(|c| WindowCookie { name: c.name().into(), domain: c.domain().unwrap_or_default().into(), value: c.value().into() })
        .collect())
}

static POPUP_COUNTER: AtomicU32 = AtomicU32::new(0);
#[cfg(not(target_os = "linux"))]
static LOGIN_PROFILE_COUNTER: AtomicU32 = AtomicU32::new(0);
/// Per-attempt WebView2 profiles for `kick-login` (and its popups), kept out of the main `EBWebView` folder so stale
/// browser cache, HSTS or shared InPrivate sessions from other windows cannot break sign-in.
#[cfg(any(not(target_os = "linux"), test))]
const LOGIN_PROFILES_DIR: &str = "login-profiles";

/// Removes leftover sign-in profiles from a previous run that crashed or was killed mid-login.
/// Call on startup before any windows are built.
#[cfg(any(not(target_os = "linux"), test))]
pub fn remove_stale_login_profiles(local_data_dir: &Path) {
    let dir = local_data_dir.join(LOGIN_PROFILES_DIR);
    if !dir.exists() {
        return;
    }
    match fs::remove_dir_all(&dir) {
        Ok(()) => log::info!("sign-in: removed stale login profiles"),
        Err(e) => log::warn!("sign-in: could not remove stale login profiles: {e}"),
    }
}

/// Closes the login window and every popup it opened (Google/Apple sign-in). Returns whether any window was open.
pub fn close_login_windows(app: &AppHandle) -> bool {
    let mut closed = false;
    for (label, window) in app.webview_windows() {
        if is_login_window(&label) {
            let _ = window.close();
            closed = true;
        }
    }
    closed
}

/// Closes the signed-in kick.com page window and its popups (called on sign-out so the InPrivate session ends).
pub fn close_kick_page_windows(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_kick_page_window(&label) {
            let _ = window.close();
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn next_login_profile_dir(app: &AppHandle) -> Option<PathBuf> {
    let base = match app.path().app_local_data_dir() {
        Ok(dir) => dir,
        Err(e) => {
            log::warn!("sign-in: could not resolve app_local_data_dir: {e}");
            return None;
        }
    };
    let seq = LOGIN_PROFILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let dir = base.join(LOGIN_PROFILES_DIR).join(format!("session-{}-{seq}", std::process::id()));
    match fs::create_dir_all(&dir) {
        Ok(()) => Some(dir),
        Err(e) => {
            log::warn!("sign-in: could not create isolated login profile dir: {e}");
            None
        }
    }
}

/// Deletes a finished login attempt's isolated profile once WebView2 releases its file handles.
#[cfg(not(target_os = "linux"))]
pub(crate) fn cleanup_login_profile_later(dir: Option<PathBuf>) {
    let Some(dir) = dir else { return };
    tauri::async_runtime::spawn(async move {
        for delay_ms in [400_u64, 1_200, 2_500] {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            if !dir.exists() || fs::remove_dir_all(&dir).is_ok() {
                return;
            }
        }
        log::debug!("sign-in: login profile {} still locked; will be removed on next startup", dir.display());
    });
}

pub const KICK_PAGE_WINDOW: &str = "kick-page";
const KICK_PAGE_POPUP_PREFIX: &str = "kick-page-popup-";

/// The kick.com page window (subscribe, gift subs) and popups it opens.
pub fn is_kick_page_window(label: &str) -> bool {
    label == KICK_PAGE_WINDOW || label.starts_with(KICK_PAGE_POPUP_PREFIX)
}

/// Paying passes through Stripe and the bank's 3-D Secure page, which can be on
/// any domain, so the page window may go to any https page. It has no IPC.
pub fn is_kick_page_url(url: &Url) -> bool {
    url.scheme() == "https" || url.as_str() == "about:blank"
}

/// Like encodeURIComponent, which is how the website stores the cookie.
pub(crate) const COOKIE_VALUE: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'!').remove(b'~').remove(b'*').remove(b'\'').remove(b'(').remove(b')');

pub(crate) fn is_slug(value: &str) -> bool {
    (1..=40).contains(&value.len()) && value.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

fn open_kick_page_popup(app: &AppHandle, features: NewWindowFeatures) -> NewWindowResponse<Wry> {
    let label = format!("{KICK_PAGE_POPUP_PREFIX}{}", POPUP_COUNTER.fetch_add(1, Ordering::Relaxed));
    let blank = Url::parse("about:blank").expect("static URL is valid");
    let built = WebviewWindowBuilder::new(app, label, WebviewUrl::External(blank))
        .window_features(features)
        .title("kick.com — SideKick")
        .incognito(true)
        .additional_browser_args(&crate::browser::browser_args())
        .build();
    match built {
        Ok(window) => {
            crate::browser::configure_webview(&window);
            NewWindowResponse::Create { window }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

/// Opens a kick.com page in an app window, already signed in with the stored website session. InPrivate: nothing
/// stays behind when it closes. Reuses the window if it's open.
fn open_kick_page(app: &AppHandle, target: Url, title: &str, size: (f64, f64)) -> AppResult<()> {
    let token = secrets::web_session()?.ok_or(AppError::WebSessionRequired)?;
    let failed = |e: tauri::Error| AppError::invalid_request(format!("could not open kick.com: {e}"));

    if let Some(window) = app.get_webview_window(KICK_PAGE_WINDOW) {
        let _ = window.set_title(title);
        window.navigate(target).map_err(failed)?;
        let _ = window.unminimize();
        let _ = window.set_focus();
        return Ok(());
    }
    let blank = Url::parse("about:blank").expect("static URL is valid");
    let popup_app = app.clone();
    let window = WebviewWindowBuilder::new(app, KICK_PAGE_WINDOW, WebviewUrl::External(blank))
        .title(title)
        .inner_size(size.0, size.1)
        .center()
        .incognito(true)
        .additional_browser_args(&crate::browser::browser_args())
        .on_new_window(move |_url, features| open_kick_page_popup(&popup_app, features))
        .build()
        .map_err(failed)?;
    crate::browser::configure_webview(&window);
    let value = utf8_percent_encode(&token, COOKIE_VALUE).to_string();
    let cookie = tauri::webview::Cookie::build((SESSION_COOKIE, value)).domain("kick.com").path("/").secure(true).build();
    window.set_cookie(cookie).map_err(failed)?;
    window.navigate(target).map_err(failed)?;
    Ok(())
}

/// Opens kick.com's subscribe page (subscribe or gift subs) in an app window.
#[tauri::command]
pub async fn open_kick_subscribe(app: AppHandle, slug: String) -> AppResult<()> {
    if !is_slug(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let target = Url::parse(&format!("https://kick.com/{slug}/subscribe")).map_err(|e| AppError::invalid_request(e.to_string()))?;
    open_kick_page(&app, target, "Subscribe — kick.com", (560.0, 820.0))
}

/// Opens a channel's popout chat on kick.com in an app window, signed in: kick.com's own user card there has the Gift a sub
/// button for one person (the payment dialog it opens cannot be reached from outside).
#[tauri::command]
pub async fn open_kick_chat(app: AppHandle, slug: String) -> AppResult<()> {
    if !is_slug(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let target = Url::parse(&format!("https://kick.com/popout/{slug}/chat")).map_err(|e| AppError::invalid_request(e.to_string()))?;
    open_kick_page(&app, target, "Chat — kick.com", (440.0, 780.0))
}

/// Opens kick.com in an app window to top up KICKs: its navbar's KICKs button opens the purchase dialog (there is no
/// page of its own). The window is wide enough for the desktop navbar, which has that button.
#[tauri::command]
pub async fn open_kick_topup(app: AppHandle) -> AppResult<()> {
    let target = Url::parse("https://kick.com/").map_err(|e| AppError::invalid_request(e.to_string()))?;
    open_kick_page(&app, target, "Top up KICKs — kick.com", (1180.0, 820.0))
}

/// Opens kick.com/drops/rewards in an app window, signed in: an event box's game code (GTA VI, …) is redeemed there, with
/// a platform and region picked on kick.com's own dialog.
#[tauri::command]
pub async fn open_kick_rewards(app: AppHandle) -> AppResult<()> {
    let target = Url::parse("https://kick.com/drops/rewards").map_err(|e| AppError::invalid_request(e.to_string()))?;
    open_kick_page(&app, target, "Rewards — kick.com", (1180.0, 820.0))
}

/// Popups opened by the login page (OAuth providers). Same isolated environment and
/// private session as the opener, so the provider can post the result back.
#[cfg(not(target_os = "linux"))]
fn open_login_popup(app: &AppHandle, features: NewWindowFeatures, profile_dir: Option<&Path>) -> NewWindowResponse<Wry> {
    let label = format!("{LOGIN_POPUP_PREFIX}{}", POPUP_COUNTER.fetch_add(1, Ordering::Relaxed));
    let blank = Url::parse("about:blank").expect("static URL is valid");
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::External(blank))
        .window_features(features)
        .title("Sign in — SideKick")
        .incognito(true)
        .additional_browser_args(&crate::browser::browser_args());
    if let Some(dir) = profile_dir {
        builder = builder.data_directory(dir.to_path_buf());
    }
    match builder.build() {
        Ok(window) => {
            crate::browser::configure_webview(&window);
            NewWindowResponse::Create { window }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

pub(crate) fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
}

/// Whether the kick.com sign-in can run here. On Linux it needs an installed
/// browser (see `external_login`); elsewhere it runs in an app window and
/// always can.
#[tauri::command]
pub fn kick_login_available() -> bool {
    #[cfg(target_os = "linux")]
    {
        use crate::external_login::{find_browser, in_snap_bin, path_lookup};
        find_browser(path_lookup, in_snap_bin).is_some()
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// One sign-in for everything: the user logs in to kick.com, which gives the
/// website session, and the same window then runs the OAuth authorization —
/// already logged in, so Kick only asks to approve. Closing the window cancels
/// at any point. On Linux that window is an installed browser, because Kick's
/// bot protection turns the login away in WebKitGTK (see `external_login`).
#[tauri::command]
pub async fn auth_sign_in(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    // Ends an attempt that still runs, and waits until it has put its session back.
    crate::auth::auth_cancel_sign_in(app.clone(), state.clone());
    let _turn = SIGNING_IN.lock().await;
    let result = sign_in(app, &state).await;
    let stored = STORED_BY_SIGN_IN.lock().expect("lock poisoned").take();
    // The kick.com step stores its session before the authorization: an attempt that ends in between must not leave the
    // website session of one account next to the sign-in of another.
    if let (Err(_), Some(stored)) = (&result, stored) {
        replace_session(&stored.token, stored.previous.as_deref())?;
    }
    result
}

async fn sign_in(app: AppHandle, state: &AppState) -> AppResult<()> {
    #[cfg(target_os = "linux")]
    {
        use crate::external_login::{find_browser, in_snap_bin, path_lookup, sign_in_external};
        match find_browser(path_lookup, in_snap_bin) {
            Some(browser) => sign_in_external(&app, state, browser).await,
            None => Err(AppError::invalid_request("no browser to sign in with")),
        }
    }
    #[cfg(not(target_os = "linux"))]
    sign_in_in_app(app, state).await
}

/// The sign-in in an app window (any method, incl. Google).
#[cfg(not(target_os = "linux"))]
async fn sign_in_in_app(app: AppHandle, state: &AppState) -> AppResult<()> {
    let profile_dir = wait_for_session(&app, &state).await?;
    let Some(window) = app.get_webview_window(LOGIN_WINDOW) else {
        close_login_windows(&app);
        cleanup_login_profile_later(profile_dir);
        return Err(AppError::AuthCancelled);
    };
    let _ = window.set_title("Allow SideKick");

    let navigator = window.clone();
    let open = move |url: String| {
        let url = Url::parse(&url).map_err(|e| AppError::AuthFailed { message: e.to_string() })?;
        navigator.navigate(url).map_err(|e| AppError::AuthFailed { message: e.to_string() })
    };
    let result = crate::auth::run_oauth(&app, &state, open, window_closed(&app)).await;
    close_login_windows(&app);
    cleanup_login_profile_later(profile_dir);
    focus_main(&app);
    result
}

/// Resolves when the login window is gone (the user closed it).
#[cfg(not(target_os = "linux"))]
async fn window_closed(app: &AppHandle) {
    while app.get_webview_window(LOGIN_WINDOW).is_some() {
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

/// Silences the window, or lets it sound again: kick.com plays its stream previews behind the sign-in form.
// shortcut: Windows only, macOS needs its own way once somebody hears a preview there.
#[cfg(windows)]
pub(crate) fn set_muted(window: &tauri::WebviewWindow, muted: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows::core::Interface;

    let applied = window.with_webview(move |platform| {
        let result = unsafe {
            platform.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_8>()).and_then(|core| core.SetIsMuted(muted))
        };
        if let Err(e) = result {
            log::warn!("sign-in: could not set the window's mute to {muted}: {e}");
        }
    });
    if let Err(e) = applied {
        log::warn!("sign-in: could not set the window's mute to {muted}: {e}");
    }
}

/// Opens the kick.com login window in an isolated WebView profile and resolves once a working session is stored.
/// The window stays open for the OAuth step; the caller closes it and cleans up the returned profile directory.
#[cfg(not(target_os = "linux"))]
async fn wait_for_session(app: &AppHandle, state: &AppState) -> AppResult<Option<PathBuf>> {
    if close_login_windows(app) {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let profile_dir = next_login_profile_dir(app);
    let url = Url::parse(LOGIN_URL).expect("static URL is valid");
    let popup_app = app.clone();
    let popup_dir = profile_dir.clone();
    let mut builder = WebviewWindowBuilder::new(app, LOGIN_WINDOW, WebviewUrl::External(url))
        .title("Sign in — SideKick")
        .inner_size(460.0, 720.0)
        .center()
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(10, 12, 11, 255))
        .initialization_script(LOGIN_SCRIPT)
        .incognito(true)
        .additional_browser_args(&crate::browser::browser_args())
        // "Continue with Google" opens a popup that reports back to its opener;
        // it must be a real linked window in the same private session.
        .on_new_window(move |_url, features| open_login_popup(&popup_app, features, popup_dir.as_deref()));
    if let Some(dir) = &profile_dir {
        builder = builder.data_directory(dir.clone());
    }
    let window = match builder.build() {
        Ok(window) => window,
        Err(e) => {
            cleanup_login_profile_later(profile_dir);
            return Err(AppError::AuthFailed { message: format!("could not open the sign-in window: {e}") });
        }
    };
    crate::browser::configure_webview(&window);
    #[cfg(windows)]
    set_muted(&window, true);

    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    let mut rejected: Option<String> = None;
    loop {
        tokio::time::sleep(POLL_INTERVAL).await;
        let Some(window) = app.get_webview_window(LOGIN_WINDOW) else {
            log::info!("sign-in: window closed before kick.com signed in (session cookie rejected: {})", rejected.is_some());
            close_login_windows(app);
            cleanup_login_profile_later(profile_dir);
            focus_main(app);
            return Err(AppError::AuthCancelled);
        };
        if Instant::now() > deadline {
            close_login_windows(app);
            cleanup_login_profile_later(profile_dir);
            focus_main(app);
            return Err(AppError::AuthTimeout);
        }
        // An error here means the window is closing; the next round finds it gone.
        let Ok(Some(token)) = window_cookie(&window, SESSION_COOKIE, "kick.com").await else { continue };
        // A guest session cookie can exist before login; only accept one Kick honours.
        if rejected.as_deref() == Some(token.as_str()) {
            continue;
        }
        match store_session(state, &token).await {
            Ok(true) => {
                log::info!("sign-in: kick.com session accepted");
                return Ok(profile_dir);
            }
            Ok(false) => {
                log::info!("sign-in: kick.com rejected the session cookie");
                rejected = Some(token);
            }
            // A failed check says nothing about the token: try it again.
            Err(e @ (AppError::Http { .. } | AppError::Network { .. })) => {
                log::warn!("sign-in: could not check the kick.com session: {e}");
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
            Err(e) => {
                close_login_windows(app);
                cleanup_login_profile_later(profile_dir);
                return Err(e);
            }
        }
    }
}

/// Async so it runs off the main thread: the Secret Service may block on a keyring unlock prompt.
#[tauri::command(async)]
pub fn kick_session_status() -> AppResult<bool> {
    Ok(secrets::web_session()?.is_some())
}


#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(url: &str) -> bool {
        is_login_url(&Url::parse(url).unwrap())
    }

    #[test]
    fn login_windows_stay_on_kick_google_and_apple_sign_in() {
        assert!(allowed("https://kick.com/"));
        assert!(allowed("https://id.kick.com/oauth/authorize?x=1"));
        assert!(allowed("https://accounts.google.com/o/oauth2/auth"));
        assert!(allowed("http://localhost:51735/callback?code=a&state=b"));
        assert!(allowed("about:blank"));
        assert!(allowed("https://accounts.youtube.com/accounts/SetSID?x=1"));
        assert!(allowed("https://accounts.google.cz/accounts/SetSID"));
        assert!(allowed("https://www.google.co.uk/"));
        assert!(allowed("https://appleid.apple.com/auth/authorize?client_id=x"));
        assert!(!allowed("https://apple.com.evil.net/"));
        assert!(!allowed("https://evilapple.com/"));
        assert!(!allowed("https://google.evil.com/"));
        assert!(!allowed("https://accounts.google.example.org/"));
        assert!(!allowed("http://kick.com/"));
        assert!(!allowed("https://kick.com.evil.net/"));
        assert!(!allowed("https://example.com/"));
        assert!(!allowed("http://localhost:1420/"));
    }

    /// Answers one request with `status`.
    async fn answer_once(status: &'static str) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let _ = stream.read(&mut [0u8; 2048]).await;
            let _ = stream.write_all(format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await;
        });
        url
    }

    #[tokio::test]
    async fn only_a_second_401_ends_the_session() {
        let http = reqwest::Client::new();
        assert!(refused_again(&http, &answer_once("401 Unauthorized").await, "t").await);
        for status in ["200 OK", "403 Forbidden", "429 Too Many Requests", "503 Service Unavailable"] {
            assert!(!refused_again(&http, &answer_once(status).await, "t").await, "{status}");
        }
        assert!(!refused_again(&http, "http://127.0.0.1:1/", "t").await, "no answer");
    }

    #[test]
    fn login_window_labels() {
        assert!(is_login_window("kick-login"));
        assert!(is_login_window("kick-login-popup-3"));
        assert!(!is_login_window("main"));
    }

    #[test]
    fn stale_login_profiles_are_removed_without_touching_siblings() {
        let root = std::env::temp_dir().join(format!("sidekick-login-profiles-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let stale = root.join(LOGIN_PROFILES_DIR).join("session-123-0");
        let keep = root.join("keep.txt");
        fs::create_dir_all(&stale).unwrap();
        fs::write(stale.join("marker"), b"x").unwrap();
        fs::write(&keep, b"ok").unwrap();

        remove_stale_login_profiles(&root);

        assert!(!root.join(LOGIN_PROFILES_DIR).exists());
        assert!(keep.exists());
        let _ = fs::remove_dir_all(&root);
    }
}
