//! Anonymous install counter: a random id and the version, sent to the same Vercel project that
//! holds the token proxy (`server/api/ping.js`). Release builds only; without a proxy it is a no-op.

use tauri::State;

use crate::error::AppResult;
use crate::AppState;

/// `.../api/token` -> `.../api/ping`.
fn ping_url() -> Option<String> {
    option_env!("KICK_AUTH_PROXY")?.strip_suffix("/token").map(|base| format!("{base}/ping"))
}

#[tauri::command]
pub async fn telemetry_ping(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let Some(url) = ping_url() else { return Ok(()) };
    let body = serde_json::json!({ "id": id, "version": env!("CARGO_PKG_VERSION") });
    state.http.post(url).json(&body).send().await?.error_for_status()?;
    Ok(())
}
