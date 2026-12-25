//! "Detailed logging" (Settings → Logs & diagnostics): more in the log for finding a bug, too noisy to record always.
//!
//! The log level follows the switch at once. What is decided when the app starts (the performance log and, on Linux, the
//! libraries' own messages) follows it after a restart, so the settings offer one.

use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use log::LevelFilter;
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

use crate::diagnostics::env_flag_on;
use crate::error::{AppError, AppResult};

const SETTING_FILE: &str = "detailed-log.json";
/// Turns it on without the settings, for when the window shows nothing.
const ENV: &str = "SIDEKICK_DETAILED_LOG";

static AT_START: OnceLock<bool> = OnceLock::new();
static ON: AtomicBool = AtomicBool::new(false);

fn saved_from(file: Option<&str>, env: Option<&str>) -> bool {
    env_flag_on(env) || file.and_then(|text| serde_json::from_str(text).ok()).unwrap_or(false)
}

fn max_level(detailed: bool, dev: bool) -> LevelFilter {
    if detailed || dev {
        LevelFilter::Debug
    } else {
        LevelFilter::Info
    }
}

fn saved<R: Runtime>(app: &AppHandle<R>) -> bool {
    let file = app.path().app_config_dir().ok().and_then(|dir| fs::read_to_string(dir.join(SETTING_FILE)).ok());
    saved_from(file.as_deref(), std::env::var(ENV).ok().as_deref())
}

fn apply(on: bool) {
    ON.store(on, Ordering::Relaxed);
    log::set_max_level(max_level(on, cfg!(debug_assertions)));
}

/// Reads the switch for this run. Call first in `setup`, once the logger is there.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    apply(*AT_START.get_or_init(|| saved(app)));
}

/// Whether this run started with it.
pub fn at_start() -> bool {
    AT_START.get().copied().unwrap_or(false)
}

/// Whether it is on now.
pub fn on() -> bool {
    ON.load(Ordering::Relaxed)
}

#[derive(Serialize)]
pub struct DetailedLogStatus {
    /// What this run started with.
    active: bool,
    /// What the next start will use.
    saved: bool,
}

#[tauri::command]
pub fn detailed_log_status<R: Runtime>(app: AppHandle<R>) -> DetailedLogStatus {
    DetailedLogStatus { active: at_start(), saved: saved(&app) }
}

#[tauri::command]
pub fn detailed_log_set<R: Runtime>(app: AppHandle<R>, enabled: bool) -> AppResult<DetailedLogStatus> {
    let dir = app.path().app_config_dir().map_err(|e| AppError::Storage { message: e.to_string() })?;
    fs::create_dir_all(&dir).map_err(|e| AppError::Storage { message: e.to_string() })?;
    fs::write(dir.join(SETTING_FILE), enabled.to_string()).map_err(|e| AppError::Storage { message: e.to_string() })?;
    let status = detailed_log_status(app);
    apply(status.saved);
    log::info!(
        "detailed logging set to {}{}",
        status.saved,
        if status.saved == enabled { "" } else { " (SIDEKICK_DETAILED_LOG keeps it on)" }
    );
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::{max_level, saved_from};
    use log::LevelFilter;

    #[test]
    fn a_missing_or_damaged_file_means_off() {
        assert!(!saved_from(None, None));
        assert!(!saved_from(Some("{oops"), None));
        assert!(!saved_from(Some("false"), None));
        assert!(saved_from(Some("true"), None));
    }

    #[test]
    fn the_environment_turns_it_on_without_the_ui() {
        assert!(saved_from(Some("false"), Some("1")));
        assert!(!saved_from(None, Some("0")));
    }

    #[test]
    fn details_need_the_switch_or_a_dev_build() {
        assert_eq!(max_level(false, false), LevelFilter::Info);
        assert_eq!(max_level(true, false), LevelFilter::Debug);
        assert_eq!(max_level(false, true), LevelFilter::Debug);
    }
}
