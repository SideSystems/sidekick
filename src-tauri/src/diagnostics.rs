//! App logs and the diagnostics report a user can send back.
//!
//! Rust and the WebView both log into one rotating file in the app's log
//! directory. Everything is passed through `redact` first: the file is meant to
//! be attached to a bug report, so tokens must never be in it.

use std::fs;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};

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
const REPORT_TAIL_BYTES: usize = 256 * 1024;
/// How much from the start of the run, when the newest part does not reach back to it.
const REPORT_HEAD_BYTES: usize = 64 * 1024;
const MAX_FRONTEND_MESSAGE_LEN: usize = 4_000;

static BEARER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(bearer\s+)[A-Za-z0-9._~+/=-]+").expect("valid regex"));
static SECRET_FIELD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)\b(access_token|refresh_token|client_secret|code_verifier|code|token|xsrf-token|authorization|cookie|password)(["']?\s*[=:]\s*["']?)[^\s"'&,;}]+"#)
        .expect("valid regex")
});

static URL_QUERY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)\b((?:https?|sidekick-hls)://[^\s?#"'<>]*)[?#][^\s"'<>]*"#).expect("valid regex")
});

/// Drops the query and fragment of http(s) and `sidekick-hls` URLs, where Kick's tokens are. Scheme, host and path stay.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn redact_urls(text: &str) -> String {
    URL_QUERY.replace_all(text, "${1}").into_owned()
}

/// Masks credentials in free text: bearer tokens, `key=value` pairs, JSON fields and headers.
pub fn redact(text: &str) -> String {
    let text = BEARER.replace_all(text, "${1}[redacted]");
    SECRET_FIELD.replace_all(&text, "${1}${2}[redacted]").into_owned()
}

/// Replaces the user's home folder by `~`: its path has their name. Backslashes may be doubled, as in JSON and `{:?}`.
fn redact_home(text: &str, home: Option<&str>) -> String {
    static PATTERN: Mutex<Option<(String, Regex)>> = Mutex::new(None);
    // Shorter is a drive or the root, not somebody's folder.
    let Some(home) = home.map(|h| h.trim_end_matches(['/', '\\'])).filter(|h| h.len() > 3) else { return text.to_owned() };
    let mut pattern = PATTERN.lock().unwrap_or_else(|e| e.into_inner());
    if pattern.as_ref().is_none_or(|(of, _)| of != home) {
        let path = home.split('\\').map(regex::escape).collect::<Vec<_>>().join(r"\\{1,2}");
        // Not the start of a longer name.
        let Ok(regex) = Regex::new(&format!(r"{path}(?P<end>[^\w.-]|$)")) else { return text.to_owned() };
        *pattern = Some((home.to_owned(), regex));
    }
    pattern.as_ref().map_or_else(|| text.to_owned(), |(_, regex)| regex.replace_all(text, "~${end}").into_owned())
}

/// The home folder of this user.
static HOME: LazyLock<Option<String>> =
    LazyLock::new(|| std::env::var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).ok());

/// Everything that may reveal who the user is, or let someone in as them.
fn redact_all(text: &str) -> String {
    redact_home(&redact(text), HOME.as_deref())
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
            let line = redact_all(&message.to_string());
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
    {
        write();
        let _ = std::thread::Builder::new().name("desktop-version".into()).spawn(|| {
            crate::system_info::desktop_version().iter().for_each(|version| log::info!("desktop version: {version}"));
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = std::thread::Builder::new().name("system-info".into()).spawn(write);
}

fn log_dir<R: Runtime>(app: &AppHandle<R>) -> AppResult<PathBuf> {
    app.path().app_log_dir().map_err(|e| AppError::Storage { message: e.to_string() })
}

/// The first line of a run, from `log_startup`.
static RUN_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^.*\[\w+::diagnostics\] SideKick \S+ started \(").expect("valid regex"));

/// Where the first line that starts at or after byte `at` begins.
fn next_line_start(text: &str, at: usize) -> usize {
    match at.checked_sub(1) {
        None => 0,
        Some(before) => text.as_bytes()[before..].iter().position(|b| *b == b'\n').map_or(text.len(), |i| before + i + 1),
    }
}

/// The part of the log for a report: its last `tail` bytes and, when this run started before them, up to `head` bytes from
/// its start, where the app says what it found and chose. Whole lines only.
fn report_log(older: &str, current: &str, head: usize, tail: usize) -> String {
    let log = format!("{older}{current}");
    if log.is_empty() {
        return "--- log (newest part) ---\n(no log file yet)".into();
    }
    let tail_start = next_line_start(&log, log.len().saturating_sub(tail));
    let mut out = String::new();
    if let Some(run) = RUN_START.find_iter(&log).last().map(|m| m.start()).filter(|start| *start < tail_start) {
        let limit = (run + head).min(tail_start);
        let end = log.as_bytes()[run..limit].iter().rposition(|b| *b == b'\n').map_or(run, |i| run + i + 1);
        out.push_str(&format!("--- log (start of this run) ---\n{}\n", &log[run..end]));
    }
    out.push_str(&format!("--- log (newest part) ---\n{}", &log[tail_start..]));
    out
}

/// The current log file and the one before it, empty when there is none.
fn read_logs(dir: &std::path::Path) -> (String, String) {
    let read = |path: PathBuf| fs::read(path).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).unwrap_or_default();
    // Rotated files are named after the time they were closed, `kick-desktop_<time>.log`.
    let older = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with(&format!("{LOG_FILE_NAME}_")) && name.ends_with(".log")
        })
        .max_by_key(|entry| entry.metadata().and_then(|m| m.modified()).ok());
    (older.map(|entry| read(entry.path())).unwrap_or_default(), read(dir.join(format!("{LOG_FILE_NAME}.log"))))
}

fn build_report<R: Runtime>(app: &AppHandle<R>) -> AppResult<String> {
    let (older, current) = read_logs(&log_dir(app)?);
    Ok(redact_all(&format!(
        "SideKick diagnostics\nversion: {}\nos: {} {}\nbuild: {}\n\n--- system ---\n{}\n\n{}",
        app.package_info().version,
        std::env::consts::OS,
        std::env::consts::ARCH,
        if cfg!(debug_assertions) { "debug" } else { "release" },
        crate::system_info::report(app).join("\n"),
        report_log(&older, &current, REPORT_HEAD_BYTES, REPORT_TAIL_BYTES)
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
    use super::{env_flag_on, redact, redact_home, report_log, time_stamp};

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

    const START: &str = "2026-12-25 10:00:00.000Z INFO  [sidekick_lib::diagnostics] SideKick 0.9.1 started (linux x86_64, release)\n";

    #[test]
    fn a_short_log_is_reported_whole() {
        let log = format!("{START}one\ntwo\n");
        assert_eq!(report_log("", &log, 200, 1000), format!("--- log (newest part) ---\n{log}"));
    }

    #[test]
    fn a_long_run_keeps_its_start() {
        let log = format!("{START}first\n{}last\n", "filler line\n".repeat(200));
        let out = report_log("", &log, 200, 300);
        assert!(out.starts_with(&format!("--- log (start of this run) ---\n{START}first\n")));
        assert!(out.contains("--- log (newest part) ---\n"));
        assert!(out.ends_with("last\n"));
    }

    #[test]
    fn the_start_may_be_in_the_previous_file() {
        let out = report_log(&format!("{START}first\n"), &"filler line\n".repeat(200), 200, 300);
        assert!(out.contains(START));
    }

    #[test]
    fn the_start_never_repeats_what_the_tail_has() {
        let log = format!("{START}{}", "filler line\n".repeat(30));
        let out = report_log("", &log, 10_000, 300);
        assert_eq!(out.matches("filler line\n").count(), 30);
    }

    #[test]
    fn no_start_and_wide_characters_are_fine() {
        let out = report_log("", &"žluťoučký kůň\n".repeat(200), 200, 301);
        assert!(out.starts_with("--- log (newest part) ---\nžluťoučký"));
        assert_eq!(report_log("", "", 200, 300), "--- log (newest part) ---\n(no log file yet)");
    }

    #[test]
    fn hides_the_name_in_the_home_folder() {
        let home = Some("/home/zetty");
        assert_eq!(redact_home("removed /home/zetty/.cache/x", home), "removed ~/.cache/x");
        assert_eq!(redact_home("HOME=/home/zetty", home), "HOME=~");
        assert_eq!(redact_home("/home/zetty2/a /home/zetty-old", home), "/home/zetty2/a /home/zetty-old");
        assert_eq!(redact_home(r"C:\Users\Jan N\AppData", Some(r"C:\Users\Jan N")), r"~\AppData");
        assert_eq!(redact_home(r#"{"p":"C:\\Users\\Jan N\\x"}"#, Some(r"C:\Users\Jan N")), r#"{"p":"~\\x"}"#);
        assert_eq!(redact_home("a/b", Some("/")), "a/b");
        assert_eq!(redact_home("a/b", None), "a/b");
    }
}
