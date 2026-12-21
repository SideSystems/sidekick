//! The public status pages of Kick and Twitch, so the app can say "Kick is down" instead of looking broken itself.
//! status.kick.com (a Datadog status page) sends no CORS headers, so the native layer fetches it; Twitch goes the same way
//! to keep one path. Only these two fixed addresses are fetched, and the JSON goes back to the page unread.

use std::time::Duration;

use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;

const TIMEOUT: Duration = Duration::from_secs(8);
const MAX_BYTES: usize = 2 * 1024 * 1024;

#[tauri::command]
pub async fn service_status(state: State<'_, AppState>, platform: String) -> AppResult<String> {
    let url = match platform.as_str() {
        "kick" => "https://status.kick.com/config.json",
        "twitch" => "https://status.twitch.com/api/v2/summary.json",
        _ => return Err(AppError::invalid_request("unknown platform")),
    };
    let response = state.http.get(url).timeout(TIMEOUT).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_BYTES {
        return Err(AppError::InvalidResponse { message: "status page is too large".into() });
    }
    String::from_utf8(bytes.to_vec()).map_err(|_| AppError::InvalidResponse { message: "status page is not text".into() })
}
