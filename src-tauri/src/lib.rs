mod auth;
mod bot_commands;
mod capture;
mod channel;
mod browser;
mod cache_reset;
mod clip_download;
mod clipboard_image;
mod emote_cache;
mod detailed_log;
mod diagnostics;
#[cfg(windows)]
mod fullscreen_fix;
mod error;
#[cfg(target_os = "linux")]
mod external_login;
#[cfg(target_os = "linux")]
mod host_env;
mod images;
mod kick;
mod kick_follow;
mod link_preview;
mod medal;
mod native_player;
mod jump_list;
mod open_in_app;
mod page_title;
mod page_watch;
mod pip;
mod blerp;
mod popout;
mod realtime_socket;
mod remux;
mod sidechat;
mod secrets;
mod service_status;
mod shazam;
mod partners;
mod state_backup;
#[cfg(target_os = "linux")]
mod stderr_log;
mod supporters;
mod system_info;
mod telemetry;
mod twitch;
mod twitch_web;
mod uploader;
mod updater;
mod watch;
mod web_session;
mod webview_recovery;
mod window_fit;

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Url, WebviewWindowBuilder, WindowEvent};

/// What the window's close button does: ask first, keep running in the tray, or quit. Mirrors the `closeAction` setting.
const CLOSE_ASK: u8 = 0;
const CLOSE_TRAY: u8 = 1;
const CLOSE_QUIT: u8 = 2;

/// Sent to the main window when the close button was pressed and the viewer is to choose.
const CLOSE_REQUESTED_EVENT: &str = "window://close-requested";
/// Sent to every window when the main window goes into the tray, and when it comes back. The page stops everything it
/// is doing while it is hidden: a hidden window must not keep a stream playing.
const HIDDEN_EVENT: &str = "window://hidden";
const SHOWN_EVENT: &str = "window://shown";
/// Whether a song plays in a window. The windows tell each other (songPlayer.ts); one that closes while it plays cannot.
const SONG_PLAYING_EVENT: &str = "song://playing";

fn song_stopped<R: Runtime>(app: &AppHandle<R>, window: &str) {
    let _ = app.emit(SONG_PLAYING_EVENT, serde_json::json!({ "window": window, "playing": false }));
}

pub struct AppState {
    http: reqwest::Client,
    auth: auth::AuthState,
    close_action: AtomicU8,
    /// Whether the page is up and can ask the question; before that (or after it crashed) closing just quits.
    close_prompt_ready: AtomicBool,
}

impl AppState {
    fn new() -> reqwest::Result<Self> {
        let http = reqwest::Client::builder()
            .user_agent(kick::USER_AGENT)
            .timeout(kick::REQUEST_TIMEOUT)
            .connect_timeout(kick::CONNECT_TIMEOUT)
            .https_only(!partners::LOCAL_SERVER)
            .build()?;
        Ok(Self { http, auth: auth::AuthState::default(), close_action: AtomicU8::new(CLOSE_ASK), close_prompt_ready: AtomicBool::new(false) })
    }
}

#[tauri::command]
fn set_close_action(state: State<'_, AppState>, action: String) {
    let value = match action.as_str() {
        "tray" => CLOSE_TRAY,
        "quit" => CLOSE_QUIT,
        _ => CLOSE_ASK,
    };
    state.close_action.store(value, Ordering::Relaxed);
}

#[tauri::command]
fn close_prompt_ready(state: State<'_, AppState>, ready: bool) {
    state.close_prompt_ready.store(ready, Ordering::Relaxed);
}

/// The viewer chose to keep running in the tray.
#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    hide_main_window(&app);
}

/// The viewer chose to quit.
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Opens a link in the user's browser (or mail app). Replaces the opener plugin's `open_url` for the page: on Linux that
/// starts `xdg-open` with this process's environment, and in the AppImage that environment makes it die on the bundled
/// libraries. Reaches what the opener capability allowed: https and mailto links only.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> error::AppResult<()> {
    let url = external_url(&url)?;
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        host_env::xdg_open(url.as_str().as_ref()).map_err(|e| error::AppError::Storage { message: format!("could not open the link: {e}") })
    }
    #[cfg(not(target_os = "linux"))]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener().open_url(url.as_str(), None::<&str>).map_err(|e| error::AppError::Storage { message: format!("could not open the link: {e}") })
    }
}

/// `url` if the page may open it: the same reach as the opener capability had (`https://*`, `mailto:*`).
fn external_url(url: &str) -> error::AppResult<Url> {
    let parsed = Url::parse(url).map_err(|_| error::AppError::invalid_request("not a link"))?;
    match parsed.scheme() {
        "https" | "mailto" => Ok(parsed),
        _ => Err(error::AppError::invalid_request("only https and mailto links can be opened")),
    }
}

/// Canonicalizes `path` and ensures it exists inside one of `allowed_roots` (Downloads or app logs).
fn reveal_target(path: &std::path::Path, allowed_roots: &[std::path::PathBuf]) -> error::AppResult<std::path::PathBuf> {
    let target = std::fs::canonicalize(path).map_err(|_| error::AppError::invalid_request("file not found"))?;
    let inside = allowed_roots
        .iter()
        .filter_map(|root| std::fs::canonicalize(root).ok())
        .any(|root| target.starts_with(&root));
    if !inside {
        return Err(error::AppError::invalid_request("path is outside allowed folders"));
    }
    Ok(target)
}

/// Opens the folder containing a downloaded clip (or diagnostic report). On Linux uses `host_env::xdg_open` so
/// AppImage's bundled libraries cannot crash the host file manager. On Windows delegates straight to
/// `tauri_plugin_opener::reveal_item_in_dir` with the original validated path (avoiding `\\?\` verbatim UNC prefixes
/// from `canonicalize`, which Explorer can mishandle).
#[tauri::command]
fn reveal_in_folder(app: AppHandle, path: String) -> error::AppResult<()> {
    let mut allowed = Vec::new();
    #[cfg(windows)]
    if let Some(home) = std::env::var_os("USERPROFILE") {
        allowed.push(std::path::PathBuf::from(home).join("Downloads"));
    }
    if let Ok(dir) = app.path().download_dir() {
        allowed.push(dir);
    }
    if let Ok(dir) = app.path().app_log_dir() {
        allowed.push(dir);
    }
    let raw = std::path::Path::new(&path);
    let target = reveal_target(raw, &allowed)?;
    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_dir() { target.as_path() } else { target.parent().unwrap_or(target.as_path()) };
        host_env::xdg_open(dir.as_os_str()).map_err(|e| error::AppError::Storage { message: format!("could not open the folder: {e}") })
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = target;
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .reveal_item_in_dir(raw)
            .map_err(|e| error::AppError::Storage { message: format!("could not open the folder: {e}") })
    }
}

/// Into the tray: the window goes, the chat window with it, and the page is told to stop playing and drawing.
fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    popout::chat_popout_close(app.clone());
    pip::close_all(app);
    let _ = app.emit(HIDDEN_EVENT, ());
}

/// Brings the main window up; when SideChat has been the only window, it is built again. A window is never built on the thread that
/// runs the event loop (a menu click, a second launch, a synchronous command): on Windows it opens and its page never loads.
pub(crate) fn show_main_window(app: &AppHandle) {
    if app.get_webview_window("main").is_none() {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(e) = build_main_window(&app) {
                log::error!("could not open the main window: {e}");
                return;
            }
            reveal_main_window(&app);
        });
        return;
    }
    reveal_main_window(app);
}

fn reveal_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    let _ = app.emit(SHOWN_EVENT, ());
}

/// The main window, for SideChat's button. Async, so the window is built off the event loop's thread.
#[tauri::command]
async fn app_show_main(app: AppHandle) {
    show_main_window(&app);
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open SideKick", true, None::<&str>)?;
    let side_chat = MenuItem::with_id(app, "sidechat", "Open SideChat", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &side_chat, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("SideKick")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "sidechat" => sidechat::open_window_later(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// The app window may only ever show our own bundle. Anything else (a stray
/// link, injected content) is refused; external links go through the opener.
fn is_app_url(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", _) => true,
        ("http" | "https", Some("tauri.localhost")) => true,
        ("http", Some("localhost")) => cfg!(debug_assertions) && url.port() == Some(1420),
        _ => false,
    }
}

/// What an app window may load in a frame, beyond `is_app_url`. WebKitGTK asks the guard about subframes too (WebView2's
/// NavigationStarting is for the main frame only), so on Linux the iframes of `EmbedPlayer` and `SongBar` have to pass it:
/// `https://player.kick.com` and `https://w.soundcloud.com`, the origins the CSP's `frame-src` allows. Elsewhere nothing more is allowed.
fn is_app_frame_url(url: &Url) -> bool {
    cfg!(target_os = "linux") && url.scheme() == "https" && matches!(url.host_str(), Some("player.kick.com" | "w.soundcloud.com")) && url.port().is_none()
}

/// Built here rather than from tauri.conf.json alone: the browser arguments depend on
/// the user's video decoding choice (see browser.rs).
fn build_main_window(app: &AppHandle) -> tauri::Result<()> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .expect("tauri.conf.json defines the main window")
        .clone();
    // The product name, so SideKick Nightly's taskbar entry says so (the Nightly config only overrides the name).
    config.title = app.package_info().name.clone();
    // Transparent only for the video subsurface below it, which shows through the page's hole (native_player::backend).
    #[cfg(target_os = "linux")]
    let config = tauri::utils::config::WindowConfig {
        transparent: native_player::backend::wants_transparent_window(),
        ..config
    };
    let _window = WebviewWindowBuilder::from_config(app, &config)?
        .additional_browser_args(&browser::browser_args())
        .build()?;
    // The window-state plugin restored the saved size while building; a size spanning several monitors is undone here.
    window_fit::fit_to_monitor(&_window, tauri::LogicalSize::new(config.width, config.height));
    browser::configure_webview(&_window);
    #[cfg(target_os = "linux")]
    native_player::install(&_window, false);
    #[cfg(windows)]
    {
        fullscreen_fix::install(&_window);
        fullscreen_fix::round_corners(&_window);
    }
    Ok(())
}

/// Whether the first windows of this run are open.
static STARTED: AtomicBool = AtomicBool::new(false);

/// The first windows of this run.
fn open_start_windows(app: &AppHandle) -> tauri::Result<()> {
    // SideChat alone when asked on the command line or in its settings; the main window comes from the tray or SideChat's button.
    let args: Vec<String> = std::env::args().collect();
    if let Some(key) = jump_list::channel_from_args(&args) {
        open_in_app::open_at_start(app, key);
    }
    if sidechat::wants_sidechat(&args) || sidechat::startup_only(app) {
        if let Err(e) = sidechat::open_window(app, false) {
            log::error!("could not open SideChat at start: {e}");
            build_main_window(app)?;
        }
    } else {
        build_main_window(app)?;
    }
    STARTED.store(true, Ordering::Relaxed);
    Ok(())
}

/// The rest of a start that cleared the browser's data first (see `cache_reset::clear_then`), called off the main thread.
#[cfg(not(windows))]
fn open_delayed_start(app: &AppHandle) {
    let tray_app = app.clone();
    let started = open_start_windows(app).and_then(|()| {
        app.run_on_main_thread(move || {
            if let Err(e) = build_tray(&tray_app) {
                log::error!("could not build the tray: {e}");
            }
        })
    });
    // No window and no tray: running on would leave a SideKick nobody can reach.
    if let Err(e) = started {
        log::error!("could not open SideKick after clearing the browser's data: {e}");
        app.exit(1);
    }
}

fn navigation_guard<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            let allowed = if web_session::is_login_window(webview.label()) {
                web_session::is_login_url(url)
            } else if twitch_web::is_twitch_window(webview.label()) {
                twitch_web::is_twitch_url(url)
            } else if web_session::is_kick_page_window(webview.label()) {
                web_session::is_kick_page_url(url)
            } else if kick_follow::is_follow_window(webview.label()) {
                kick_follow::is_follow_url(url)
            } else if blerp::is_blerp_window(webview.label()) {
                blerp::is_blerp_url(url)
            } else {
                is_app_url(url) || is_app_frame_url(url)
            };
            // Shows where a sign-in stopped. Never the query: it carries OAuth codes.
            if allowed && (web_session::is_login_window(webview.label()) || webview.label() == twitch_web::SIGN_IN) {
                log::info!("sign-in: {} at {}{}", webview.label(), url.origin().ascii_serialization(), url.path());
            }
            // A silently blocked navigation looks like an endless spinner; say so in the log.
            if !allowed {
                log::warn!("navigation-guard: blocked {} in '{}'", url.origin().ascii_serialization(), webview.label());
            }
            allowed
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    diagnostics::log_panics();
    let state = AppState::new().expect("failed to build HTTP client");

    tauri::Builder::default()
        // Must be registered first so a second launch focuses this one.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // Still starting: the first window is about to open. One built here would get in its way, or in the way of clearing
            // the browser's data before it.
            if !STARTED.load(Ordering::Relaxed) {
                return;
            }
            if let Some(key) = jump_list::channel_from_args(&args) {
                open_in_app::open_from_jump_list(app, key);
            } else if sidechat::wants_sidechat(&args) {
                sidechat::open_window_later(app);
            } else {
                show_main_window(app);
            }
        }))
        .plugin(diagnostics::plugin())
        // Unified window-state plugin: logical pixels in .window-state.json on Wayland, tauri-plugin-window-state elsewhere.
        // The hidden windows must stay hidden: restoring VISIBLE would show them.
        .plugin(window_fit::plugin(&[kick_follow::FOLLOW_WINDOW, twitch_web::READER, twitch_web::STREAM]))
        // Its click script runs in every window and takes over `target="_blank"` links, then fails where the page has no IPC:
        // in the Blerp window the login link did nothing. The app opens its own links through `open_external`.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(state_backup::plugin())
        .plugin(tauri_plugin_notification::init())
        .plugin(navigation_guard())
        // Animated chat emotes as still sprites on Linux (see emote_cache.rs); answered off the main thread.
        .register_asynchronous_uri_scheme_protocol(emote_cache::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn(async move { responder.respond(emote_cache::respond(&app, &path).await) });
        })
        .manage(state)
        .manage(watch::WatchState::default())
        .manage(updater::UpdateState::default())
        .manage(popout::PopoutState::default())
        .manage(pip::PipState::default())
        .manage(open_in_app::PendingChannel::default())
        .manage(realtime_socket::RealtimeSockets::default())
        // A page that (re)loads starts with no sockets and no native player; the ones its previous page opened are closed.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                if is_app_url(payload.url()) {
                    page_watch::started(webview);
                }
                realtime_socket::close_for_webview(&webview.state::<realtime_socket::RealtimeSockets>(), webview.label());
                #[cfg(target_os = "linux")]
                native_player::stop_for_dead_page(webview.label());
            }
        })
        .setup(|app| {
            detailed_log::init(app.handle());
            state_backup::init(app.handle());
            // First, so a report that starts with this run has everything below.
            diagnostics::log_startup(app.handle());
            #[cfg(target_os = "linux")]
            if detailed_log::at_start() {
                if let Err(e) = stderr_log::start() {
                    log::warn!("could not record stderr: {e}");
                }
            }
            // Decides the video backend here, on the main thread: the first main window may be built on another one.
            #[cfg(target_os = "linux")]
            let _ = native_player::backend::wants_transparent_window();
            log::info!("native player: libmpv {}", if native_player::libmpv_loaded() { "available" } else { "unavailable" });
            browser::init(app.handle());
            diagnostics::log_system(app.handle());
            // After `browser::init`: on Linux it sets the environment WebKit reads when it is first used.
            let clear_browser_data = cache_reset::take_pending(app.handle());
            #[cfg(windows)]
            if let (true, Ok(data)) = (clear_browser_data, app.path().app_local_data_dir()) {
                cache_reset::remove_webview2_data(&data);
            }
            // A sign-in the app was killed during leaves its browser profile behind.
            #[cfg(target_os = "linux")]
            if let (Ok(data), Ok(home)) = (app.path().app_local_data_dir(), app.path().home_dir()) {
                external_login::remove_stale_profiles(&data, &home);
            }
            #[cfg(not(target_os = "linux"))]
            if let Ok(data) = app.path().app_local_data_dir() {
                web_session::remove_stale_login_profiles(&data);
                twitch_web::forget_signed_out_profile(&data);
            }
            #[cfg(not(windows))]
            if clear_browser_data {
                cache_reset::clear_then(app.handle().clone(), open_delayed_start);
                return Ok(());
            }
            open_start_windows(app.handle())?;
            build_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() != "main" {
                    return;
                }
                let state = window.state::<AppState>();
                match state.close_action.load(Ordering::Relaxed) {
                    CLOSE_TRAY => {
                        api.prevent_close();
                        hide_main_window(window.app_handle());
                    }
                    // SideChat is open: closing the main window leaves it running, so there is nothing to ask.
                    CLOSE_ASK if sidechat::is_open(window.app_handle()) => {}
                    CLOSE_ASK if state.close_prompt_ready.load(Ordering::Relaxed) => {
                        api.prevent_close();
                        let _ = window.app_handle().emit(CLOSE_REQUESTED_EVENT, ());
                    }
                    _ => {}
                }
            }
            WindowEvent::Destroyed => match window.label() {
                popout::CHAT_POPOUT_WINDOW => {
                    popout::on_closed(window.app_handle());
                    song_stopped(window.app_handle(), window.label());
                }
                sidechat::SIDECHAT_WINDOW => song_stopped(window.app_handle(), window.label()),
                // The chat window alone would keep the app running with no way back to it.
                // The chat window alone would keep the app running with no way back to it. SideChat is its own window and stays.
                "main" => {
                    popout::chat_popout_close(window.app_handle().clone());
                    blerp::close(window.app_handle());
                    pip::close_all(window.app_handle());
                    twitch_web::stop_collecting(window.app_handle());
                }
                label if label.starts_with(pip::PIP_PREFIX) => pip::on_closed(window.app_handle(), label),
                _ => {}
            },
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            emote_cache::emote_sprite,
            native_player::native_player_available,
            native_player::native_player_many,
            native_player::commands::native_player_open,
            native_player::commands::native_player_open_file,
            native_player::commands::native_player_seek,
            native_player::commands::native_player_set_loop,
            native_player::commands::native_player_close,
            native_player::commands::native_player_close_all,
            native_player::commands::native_player_set_rect,
            native_player::commands::native_player_set,
            native_player::commands::native_player_set_audio,
            native_player::commands::native_player_set_quality,
            native_player::commands::native_player_seek_wall,
            native_player::commands::native_player_go_live,
            native_player::commands::native_player_set_recording,
            native_player::commands::native_player_heard,
            kick::kick_request,
            shazam::recognize_song,
            kick::playlist::fetch_master_playlist,
            twitch::twitch_device_start,
            twitch::twitch_device_poll,
            twitch::twitch_session,
            twitch::twitch_sign_out,
            twitch::twitch_chat_token,
            twitch::twitch_helix,
            twitch::twitch_set_color,
            twitch_web::open_twitch_chat,
            twitch_web::collect_twitch_drops,
            twitch_web::open_twitch_inventory,
            twitch_web::read_twitch_inventory,
            twitch_web::open_twitch_sign_in,
            twitch_web::close_twitch_sign_in,
            twitch::twitch_vod_fetch,
            realtime_socket::realtime_open,
            realtime_socket::realtime_send,
            realtime_socket::realtime_close,
            clip_download::download_clip,
            clipboard_image::clipboard_image,
            images::resolve_ctrlv,
            images::resolve_tenor,
            images::gif_search,
            images::fetch_discord_image,
            capture::capture_page,
            images::fetch_card_image,
            service_status::service_status,
            images::fetch_ctrlv_image,
            uploader::upload_media,
            uploader::cancel_upload,
            uploader::resolve_kappalol,
            link_preview::link_preview,
            medal::medal_clip,
            bot_commands::botrix_commands,
            bot_commands::streamelements_commands,
            bot_commands::botti2k_commands,
            page_title::page_info,
            auth::auth_status,
            auth::auth_restore,
            auth::auth_sign_in_browser,
            web_session::auth_sign_in,
            auth::auth_cancel_sign_in,
            auth::auth_sign_out,
            auth::app_credentials_save,
            auth::app_credentials_clear,
            set_close_action,
            close_prompt_ready,
            hide_to_tray,
            quit_app,
            open_external,
            reveal_in_folder,
            blerp::blerp_open,
            popout::chat_popout_open,
            popout::chat_popout_close,
            popout::chat_popout_slug,
            pip::pip_open,
            pip::pip_close,
            pip::pip_list,
            sidechat::sidechat_open,
            jump_list::jump_list_set,
            jump_list::jump_list_avatar,
            sidechat::sidechat_set_on_top,
            sidechat::sidechat_is_open,
            sidechat::sidechat_startup_only,
            sidechat::sidechat_set_startup_only,
            app_show_main,
            open_in_app::app_open_channel,
            open_in_app::app_take_pending_channel,
            open_in_app::clip_window_open,
            web_session::kick_session_status,
            web_session::kick_login_available,
            web_session::open_kick_subscribe,
            web_session::open_kick_topup,
            web_session::open_kick_rewards,
            web_session::open_kick_chat,
            kick_follow::kick_set_follow,
            watch::watch_tracking,
            watch::watch_tracking_set,
            diagnostics::diagnostics_report,
            diagnostics::diagnostics_export,
            diagnostics::log_folder_open,
            diagnostics::log_frontend,
            browser::video_decode_status,
            browser::video_decode_set,
            browser::gpu_acceleration_status,
            browser::gpu_acceleration_set,
            browser::media_keys_status,
            browser::media_keys_set,
            browser::app_restart,
            cache_reset::reset_webview_cache,
            telemetry::telemetry_ping,
            partners::partners_list,
            partners::badges_list,
            partners::badges_set_visibility,
            partners::badges_admin_grant,
            partners::badges_admin_revoke,
            partners::partners_me,
            partners::partners_apply,
            partners::partners_pending,
            partners::partners_decide,
            partners::partners_layout,
            partners::partners_dashboard,
            partners::partners_layout_save,
            partners::partners_layout_reset,
            partners::partners_media,
            partners::partners_media_file,
            partners::partners_media_remove,
            partners::partners_media_pending,
            partners::partners_media_decide,
            partners::partners_editor_find,
            partners::partners_editor_add,
            partners::partners_editor_remove,
            partners::partners_discord_start,
            partners::partners_discord_verify,
            partners::partners_discord_remove,
            partners::partners_discord_oauth,
            supporters::supporters_list,
            supporters::supporters_me,
            supporters::supporters_look,
            supporters::supporters_choose,
            supporters::supporters_link_twitch,
            supporters::supporters_unlink_twitch,
            supporters::supporters_portal,
            supporters::supporters_thanks,
            supporters::supporters_beat,
            supporters::supporters_open,
            supporters::supporters_background,
            supporters::supporters_background_remove,
            supporters::supporters_background_file,
            supporters::supporters_background_report,
            supporters::supporters_background_pending,
            supporters::supporters_background_decide,
            updater::update_check,
            updater::update_history,
            updater::update_install,
            updater::nightly_install,
            diagnostics::perf_log_enabled,
            page_watch::page_stage,
            detailed_log::detailed_log_status,
            detailed_log::detailed_log_set,
        ])
        .build(tauri::generate_context!())
        .expect("error while building SideKick")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                native_player::shutdown();
                // A run without this line crashed or was killed.
                log::info!("SideKick stopped");
                #[cfg(target_os = "linux")]
                stderr_log::stop();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_links_are_https_and_mailto_only() {
        assert!(external_url("https://kick.com/xqc").is_ok());
        assert!(external_url("HTTPS://kick.com/xqc").is_ok());
        assert!(external_url("mailto:someone@example.com").is_ok());
        assert!(external_url("http://kick.com").is_err());
        assert!(external_url("file:///etc/passwd").is_err());
        assert!(external_url("javascript:alert(1)").is_err());
        assert!(external_url("/home/u").is_err());
        assert!(external_url("").is_err());
    }

    #[test]
    fn reveal_target_only_allows_files_inside_allowed_roots() {
        let root = std::env::temp_dir().join(format!("sidekick-reveal-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let downloads = root.join("downloads");
        let outside = root.join("outside");
        std::fs::create_dir_all(&downloads).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let clip = downloads.join("clip.mp4");
        let secret = outside.join("secret.txt");
        std::fs::write(&clip, b"").unwrap();
        std::fs::write(&secret, b"").unwrap();

        assert!(reveal_target(&clip, &[downloads.clone()]).is_ok());
        assert!(reveal_target(&secret, &[downloads.clone()]).is_err());
        assert!(reveal_target(&downloads.join("../outside/secret.txt"), &[downloads.clone()]).is_err());
        assert!(reveal_target(&downloads.join("missing.mp4"), &[downloads.clone()]).is_err());

        let _ = std::fs::remove_dir_all(&root);
    }

    fn frame(url: &str) -> bool {
        is_app_frame_url(&Url::parse(url).unwrap())
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_app_windows_allow_the_players_frames() {
        assert!(frame("https://player.kick.com/xqc"));
        assert!(frame("https://w.soundcloud.com/player/?url=x"));
        assert!(!frame("https://soundcloud.com/forss"));
        assert!(!frame("http://player.kick.com/xqc"));
        assert!(!frame("https://player.kick.com.evil.example/xqc"));
        assert!(!frame("https://evil.example"));
        assert!(!is_app_url(&Url::parse("https://evil.example").unwrap()));
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn other_app_windows_allow_no_frames_beyond_the_app() {
        assert!(!frame("https://player.kick.com/xqc"));
    }
}
