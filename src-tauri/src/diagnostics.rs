//! App logs and the diagnostics report a user can send back.
//!
//! Rust and the WebView both log into one rotating file in the app's log
//! directory. Everything is passed through `redact` first: the file is meant to
//! be attached to a bug report, so tokens must never be in it.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::LazyLock;

use regex::Regex;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};
#[cfg(not(target_os = "linux"))]
use tauri_plugin_opener::OpenerExt;

use crate::error::{AppError, AppResult};

const LOG_FILE_NAME: &str = "kick-desktop";
const MAX_LOG_FILE_BYTES: u128 = 2 * 1024 * 1024;
const KEPT_LOG_FILES: usize = 4;
/// How much of the newest log goes into a report.
const REPORT_TAIL_BYTES: u64 = 256 * 1024;
const MAX_FRONTEND_MESSAGE_LEN: usize = 4_000;

static BEARER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(bearer\s+)[A-Za-z0-9._~+/=-]+").expect("valid regex"));
static SECRET_FIELD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)\b(access_token|refresh_token|client_secret|code_verifier|code|token|xsrf-token|authorization|cookie|password)(["']?\s*[=:]\s*["']?)[^\s"'&,;}]+"#)
        .expect("valid regex")
});

/// Masks credentials in free text: bearer tokens, `key=value` pairs, JSON fields and headers.
pub fn redact(text: &str) -> String {
    let text = BEARER.replace_all(text, "${1}[redacted]");
    SECRET_FIELD.replace_all(&text, "${1}${2}[redacted]").into_owned()
}

/// The logger: a rotating file in the log directory (plus the console in dev), secrets masked.
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let level = if cfg!(debug_assertions) { log::LevelFilter::Debug } else { log::LevelFilter::Info };
    let mut targets = vec![Target::new(TargetKind::LogDir { file_name: Some(LOG_FILE_NAME.into()) })];
    if cfg!(debug_assertions) {
        targets.push(Target::new(TargetKind::Stdout));
    }
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .targets(targets)
        .level(level)
        // Our own lines may go down to debug; `detailed_log` sets the global maximum that lets them through.
        .level_for(env!("CARGO_CRATE_NAME"), log::LevelFilter::Debug)
        .level_for("webview", log::LevelFilter::Debug)
        // The HTTP and websocket stacks are chatty below warn.
        .level_for("hyper_util", log::LevelFilter::Warn)
        .level_for("reqwest", log::LevelFilter::Warn)
        .level_for("keyring", log::LevelFilter::Warn)
        .level_for("tungstenite", log::LevelFilter::Warn)
        .level_for("tokio_tungstenite", log::LevelFilter::Warn)
        .level_for("tao", log::LevelFilter::Warn)
        .level_for("wry", log::LevelFilter::Warn)
        .max_file_size(MAX_LOG_FILE_BYTES)
        .rotation_strategy(RotationStrategy::KeepSome(KEPT_LOG_FILES))
        .format(|out, message, record| {
            let line = redact(&message.to_string());
            out.finish(format_args!(
                "{} {:<5} [{}] {}",
                time_stamp(),
                record.level(),
                record.target(),
                line
            ))
        })
        .build()
}

/// `2026-10-07 14:03:21.123` in UTC, without pulling in a date crate.
fn time_stamp() -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    let secs = now.as_secs() as i64;
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // Civil-from-days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}.{:03}Z",
        rem / 3_600,
        rem % 3_600 / 60,
        rem % 60,
        now.subsec_millis()
    )
}

/// Panics go to the log too (they abort in release, and nobody sees stderr).
pub fn log_panics() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("panic: {info}");
        log::logger().flush();
        previous(info);
    }));
}

pub fn log_startup<R: Runtime>(app: &AppHandle<R>) {
    log::info!(
        "SideKick {} started ({} {}, {})",
        app.package_info().version,
        std::env::consts::OS,
        std::env::consts::ARCH,
        if cfg!(debug_assertions) { "debug" } else { "release" }
    );
}

/// Detailed logging: the computer in the log itself, for a log file sent without the report. Call after `browser::init`.
pub fn log_system<R: Runtime>(app: &AppHandle<R>) {
    if !crate::detailed_log::at_start() {
        return;
    }
    let app = app.clone();
    let write = move || crate::system_info::lines(&app).iter().for_each(|line| log::info!("{line}"));
    // GDK answers only here, on the main thread. Elsewhere it starts programs, which must not hold up the window.
    #[cfg(target_os = "linux")]
    write();
    #[cfg(not(target_os = "linux"))]
    let _ = std::thread::Builder::new().name("system-info".into()).spawn(write);
}

fn log_dir<R: Runtime>(app: &AppHandle<R>) -> AppResult<PathBuf> {
    app.path().app_log_dir().map_err(|e| AppError::Storage { message: e.to_string() })
}

/// The newest `REPORT_TAIL_BYTES` of the current log, cut at a line start.
fn log_tail(dir: &std::path::Path) -> String {
    let path = dir.join(format!("{LOG_FILE_NAME}.log"));
    let Ok(mut file) = fs::File::open(path) else {
        return "(no log file yet)".into();
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(REPORT_TAIL_BYTES);
    let mut bytes = Vec::new();
    if file.seek(SeekFrom::Start(start)).is_err() || file.read_to_end(&mut bytes).is_err() {
        return "(log file could not be read)".into();
    }
    let text = String::from_utf8_lossy(&bytes);
    let text = if start > 0 { text.split_once('\n').map_or("", |(_, rest)| rest) } else { &text };
    text.to_string()
}

fn build_report<R: Runtime>(app: &AppHandle<R>) -> AppResult<String> {
    let dir = log_dir(app)?;
    Ok(redact(&format!(
        "SideKick diagnostics\nversion: {}\nos: {} {}\nbuild: {}\n\n--- system ---\n{}\n\n--- log (newest part) ---\n{}",
        app.package_info().version,
        std::env::consts::OS,
        std::env::consts::ARCH,
        if cfg!(debug_assertions) { "debug" } else { "release" },
        crate::system_info::lines(app).join("\n"),
        log_tail(&dir)
    )))
}

/// Whether an environment variable's value turns something on: anything but empty or `0`.
pub fn env_flag_on(value: Option<&str>) -> bool {
    matches!(value.map(str::trim), Some(v) if !v.is_empty() && v != "0")
}

/// Detailed logging or `SIDEKICK_PERF_LOG=1`: every 5 s the log says what repaints, the page side (`startPerfLog` in `perfProbe.ts`) and
/// the window side (WebView draws and video renders, Linux).
pub fn perf_log() -> bool {
    crate::detailed_log::at_start() || env_flag_on(std::env::var("SIDEKICK_PERF_LOG").ok().as_deref())
}

#[tauri::command]
pub fn perf_log_enabled() -> bool {
    perf_log()
}

/// The report as text, for the clipboard.
#[tauri::command]
pub fn diagnostics_report<R: Runtime>(app: AppHandle<R>) -> AppResult<String> {
    build_report(&app)
}

/// Writes the report into the log folder and shows it there, ready to attach.
#[tauri::command]
pub fn diagnostics_export<R: Runtime>(app: AppHandle<R>) -> AppResult<String> {
    let dir = log_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| AppError::Storage { message: e.to_string() })?;
    let path = dir.join("diagnostics.txt");
    fs::write(&path, build_report(&app)?).map_err(|e| AppError::Storage { message: e.to_string() })?;
    #[cfg(target_os = "linux")]
    crate::host_env::xdg_open(dir.as_os_str()).map_err(|e| AppError::Storage { message: e.to_string() })?;
    #[cfg(not(target_os = "linux"))]
    app.opener().reveal_item_in_dir(&path).map_err(|e| AppError::Storage { message: e.to_string() })?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub fn log_folder_open<R: Runtime>(app: AppHandle<R>) -> AppResult<()> {
    let dir = log_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| AppError::Storage { message: e.to_string() })?;
    // On Linux with the host environment (`host_env`): with an AppImage's, `xdg-open` dies on the bundled libraries.
    #[cfg(target_os = "linux")]
    let opened = crate::host_env::xdg_open(dir.as_os_str()).map_err(|e| e.to_string());
    #[cfg(not(target_os = "linux"))]
    let opened = app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(|e| e.to_string());
    opened.map_err(|message| AppError::Storage { message })
}

/// Lets the WebView write into the same log (errors, warnings, unhandled rejections).
#[tauri::command]
pub fn log_frontend(level: String, message: String) {
    let message: String = message.chars().take(MAX_FRONTEND_MESSAGE_LEN).collect();
    match level.as_str() {
        "error" => log::error!(target: "webview", "{message}"),
        "warn" => log::warn!(target: "webview", "{message}"),
        "debug" => log::debug!(target: "webview", "{message}"),
        _ => log::info!(target: "webview", "{message}"),
    }
}

#[cfg(test)]
mod tests {
    use super::{env_flag_on, redact, time_stamp};

    #[test]
    fn masks_bearer_tokens() {
        assert_eq!(redact("Authorization: Bearer abc.DEF-123"), "Authorization: [redacted] [redacted]");
        assert_eq!(redact("sent Bearer abc123 ok"), "sent Bearer [redacted] ok");
    }

    #[test]
    fn masks_key_value_pairs_and_json() {
        assert_eq!(redact("GET /cb?code=xyz&state=1"), "GET /cb?code=[redacted]&state=1");
        assert_eq!(redact(r#"{"access_token":"abc","expires_in":3600}"#), r#"{"access_token":"[redacted]","expires_in":3600}"#);
        assert_eq!(redact("client_secret = s3cr3t"), "client_secret = [redacted]");
    }

    #[test]
    fn leaves_ordinary_text_alone() {
        let line = "kick_request GET /public/v1/channels failed: http status 404, status_code=404";
        assert_eq!(redact(line), line);
    }

    #[test]
    fn time_stamp_looks_like_a_date() {
        let stamp = time_stamp();
        assert_eq!(stamp.len(), 24);
        assert!(stamp.starts_with("20"));
    }

    #[test]
    fn a_flag_turns_on_with_any_value_but_zero() {
        assert!(env_flag_on(Some("1")));
        assert!(env_flag_on(Some("yes")));
        assert!(!env_flag_on(Some("0")));
        assert!(!env_flag_on(Some(" ")));
        assert!(!env_flag_on(None));
    }
}
