//! The single HTTP choke point for Kick. The frontend describes a request; this
//! module validates it against an allowlist, attaches credentials and maps
//! failures to typed errors. Tokens never reach the WebView.

mod bodies;
pub mod playlist;
mod rate_limit;
mod request;
mod routes;
mod text;

use std::time::Duration;

use reqwest::StatusCode;
use serde_json::Value;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;
pub(crate) use playlist::{is_signed_recording, validate_playlist_url, RECORDING_HOST};
use rate_limit::*;
use request::{Api, AuthMode, HttpMethod, KickRequest};
use routes::{uses_optional_session, validate};

const OFFICIAL_BASE: &str = "https://api.kick.com";

/// Undocumented website API. Only the channel lookup (chatroom id, stream URL) is allowed.
const WEB_BASE: &str = "https://kick.com";

/// Undocumented web-app API. Only the featured livestreams list is allowed.
const WEB_APP_BASE: &str = "https://web.kick.com";

/// Undocumented search API (the kick.com search box). Only anonymous GET /api/v1/search?query=.
const SEARCH_BASE: &str = "https://search.kick.com";

pub const USER_AGENT: &str = concat!("KickDesktop/", env!("CARGO_PKG_VERSION"));
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

fn retry_after(response: &reqwest::Response) -> Option<u64> {
    response.headers().get("retry-after")?.to_str().ok()?.trim().parse().ok()
}

/// The readable part of an error body: Kick's `message` (or `error`), never HTML, short.
fn error_detail(body: &str) -> Option<String> {
    let text = match serde_json::from_str::<Value>(body) {
        Ok(json) => ["message", "error"]
            .iter()
            .find_map(|key| json.get(key).and_then(Value::as_str))
            .or_else(|| json.pointer("/status/message").and_then(Value::as_str))
            .or_else(|| json.pointer("/data/message").and_then(Value::as_str))
            // Some refusals carry only a type, e.g. {"data": {"type": "INSUFFICIENT_FUNDS"}} for a Kicks gift.
            .or_else(|| json.pointer("/data/type").and_then(Value::as_str).filter(|t| t.chars().all(|c| c.is_ascii_uppercase() || c == '_')))?
            .to_owned(),
        Err(_) if !body.trim_start().starts_with('<') => body.to_owned(),
        Err(_) => return None,
    };
    let cleaned: String = text.chars().filter(|c| !c.is_control()).take(200).collect();
    let cleaned = cleaned.trim().to_owned();
    (!cleaned.is_empty()).then_some(cleaned)
}

async fn into_json(response: reqwest::Response) -> AppResult<Value> {
    let status = response.status();
    match status {
        s if s.is_success() => {
            let text = response.text().await?;
            if text.trim().is_empty() {
                return Ok(Value::Null);
            }
            serde_json::from_str(&text).map_err(|e| AppError::InvalidResponse { message: e.to_string() })
        }
        StatusCode::UNAUTHORIZED => Err(AppError::Unauthorized),
        StatusCode::TOO_MANY_REQUESTS => Err(AppError::RateLimited { retry_after_secs: retry_after(&response) }),
        s => {
            let body = response.text().await.unwrap_or_default();
            Err(AppError::Http { status: s.as_u16(), detail: error_detail(&body) })
        }
    }
}

async fn send(state: &AppState, request: &KickRequest, bearer: Option<&str>) -> AppResult<reqwest::Response> {
    let base = match request.api {
        Api::Official => OFFICIAL_BASE,
        Api::Web => WEB_BASE,
        Api::WebApp => WEB_APP_BASE,
        Api::Search => SEARCH_BASE,
    };
    let mut builder = state
        .http
        .request(request.method.into(), format!("{base}{}", request.path))
        .header("Accept", "application/json")
        .query(&request.query);
    if let Some(token) = bearer {
        builder = builder.bearer_auth(token);
    }
    if let Some(body) = &request.body {
        builder = builder.json(body);
    }
    Ok(builder.send().await?)
}

/// Resolves the token for a request: `(token, is_user_token)`.
async fn bearer_for(state: &AppState, mode: AuthMode) -> AppResult<(String, bool)> {
    match state.auth.user_token(&state.http).await {
        Ok(Some(token)) => return Ok((token, true)),
        Ok(None) => {}
        // The sign-in could not be renewed but is kept (see `user_token`): public data must not wait for it.
        Err(AppError::Http { status: 400..=499, .. }) if mode == AuthMode::Auto => {}
        Err(error) => return Err(error),
    }
    match mode {
        AuthMode::User => Err(AppError::Unauthorized),
        AuthMode::Auto => Ok((state.auth.app_token(&state.http).await?, false)),
    }
}

#[tauri::command]
pub async fn kick_request(state: State<'_, AppState>, request: KickRequest) -> AppResult<Value> {
    // Only reads wait: sending chat or a moderation action has its own limits and must not be held by a limited read.
    let read = matches!(request.method, HttpMethod::Get);
    let _permit = if read {
        if let Some(secs) = cooldown_left(request.api) {
            return Err(AppError::RateLimited { retry_after_secs: Some(secs) });
        }
        let permit = match web_gate_index(request.api) {
            Some(idx) => WEB_READ_GATE[idx].acquire().await.ok(),
            None => None,
        };
        // Re-check after waiting for a permit or read slot: an in-flight read may have started a cooldown meanwhile.
        if let Some(secs) = cooldown_left(request.api) {
            return Err(AppError::RateLimited { retry_after_secs: Some(secs) });
        }
        let wait = reserve_read_slot(request.api);
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
            if let Some(secs) = cooldown_left(request.api) {
                return Err(AppError::RateLimited { retry_after_secs: Some(secs) });
            }
        }
        permit
    } else {
        None
    };
    let started = std::time::Instant::now();
    let result = kick_request_inner(&state, &request).await;
    if read {
        match &result {
            Err(AppError::RateLimited { retry_after_secs }) => note_rate_limited(request.api, *retry_after_secs),
            Ok(_) => note_read_ok(request.api),
            Err(_) => {}
        }
    }
    let elapsed_ms = started.elapsed().as_millis();
    match &result {
        Ok(_) => log_success(&request, elapsed_ms),
        Err(error) => log_failure(&request, error, elapsed_ms),
    }
    result
}

fn method_name(method: HttpMethod) -> &'static str {
    match method {
        HttpMethod::Get => "GET",
        HttpMethod::Post => "POST",
        HttpMethod::Patch => "PATCH",
        HttpMethod::Put => "PUT",
        HttpMethod::Delete => "DELETE",
    }
}

fn api_name(api: Api) -> &'static str {
    match api {
        Api::Official => "official",
        Api::Web => "web",
        Api::WebApp => "webapp",
        Api::Search => "search",
    }
}

/// The shape of a request body for the log, never its text: numbers, booleans and ids by value,
/// anything free-form (chat text, reasons, titles) only by length, nested data by size.
/// `{"broadcaster_user_id": 11, "reason": "spam"}` → `broadcaster_user_id=11 reason(4)`.
fn body_shape(body: &Option<Value>) -> String {
    let Some(Value::Object(map)) = body else { return String::from("no body") };
    let shown = |key: &str| key.ends_with("id") || matches!(key, "state" | "command" | "duration" | "amount" | "permanent");
    map.iter()
        .map(|(key, value)| match value {
            Value::Number(n) => format!("{key}={n}"),
            Value::Bool(b) => format!("{key}={b}"),
            Value::String(s) if shown(key) && s.chars().count() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => {
                format!("{key}={s}")
            }
            Value::String(s) => format!("{key}({})", s.chars().count()),
            Value::Array(items) => format!("{key}[{}]", items.len()),
            Value::Object(inner) => format!("{key}{{{}}}", inner.len()),
            Value::Null => format!("{key}=null"),
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// What was asked, for every log line: no query values (they can carry user input) and no body text.
fn describe_request(request: &KickRequest) -> String {
    format!(
        "{} {}{}{} auth={} [{}]",
        method_name(request.method),
        api_name(request.api),
        request.path,
        // Only the keys: values can be searches or cursors, but a page 2 must not read like the same request twice.
        if request.query.is_empty() {
            String::new()
        } else {
            format!("?{}", request.query.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>().join("&"))
        },
        if request.auth == AuthMode::User { "user" } else { "auto" },
        body_shape(&request.body)
    )
}

/// Requests that change something (moderation, bets, votes, follows…) are logged when they succeed
/// too, so a report shows what the app sent. Reads stay at debug level.
fn log_success(request: &KickRequest, elapsed_ms: u128) {
    let line = format!("kick_request {} ok in {elapsed_ms} ms", describe_request(request));
    if matches!(request.method, HttpMethod::Get) {
        log::debug!("{line}");
    } else {
        log::info!("{line}");
    }
}

/// Failed requests go to the log with what was asked and what Kick answered. Expected misses stay quiet.
fn log_failure(request: &KickRequest, error: &AppError, elapsed_ms: u128) {
    let line = format!("kick_request {} -> {error} ({elapsed_ms} ms)", describe_request(request));
    match error {
        AppError::Unauthorized | AppError::WebSessionRequired | AppError::Http { status: 404, .. } => log::debug!("{line}"),
        _ => log::warn!("{line}"),
    }
}

async fn kick_request_inner(state: &AppState, request: &KickRequest) -> AppResult<Value> {
    validate(request)?;
    if request.api == Api::Search {
        return into_json(send(state, request, None).await?).await;
    }
    if matches!(request.api, Api::Web | Api::WebApp) {
        // Public website routes go out anonymously, except where a session unlocks sub-only recordings or enriches the answer.
        if request.auth == AuthMode::Auto {
            let session = if uses_optional_session(request) { crate::secrets::web_session()? } else { None };
            if let Some(session) = session {
                match into_json(send(state, request, Some(&session)).await?).await {
                    // An expired session still gets the public sets.
                    Err(AppError::Unauthorized) => {}
                    other => return other,
                }
            }
            return into_json(send(state, request, None).await?).await;
        }
        // User routes (follows) need the kick.com website session; OAuth tokens are rejected there.
        let session = crate::secrets::web_session()?.ok_or(AppError::WebSessionRequired)?;
        return match into_json(send(state, request, Some(&session)).await?).await {
            Err(AppError::Unauthorized) => {
                Err(crate::web_session::unauthorized_error(&state.http, &session, &describe_request(request)).await?)
            }
            other => other,
        };
    }

    let (token, is_user) = bearer_for(state, request.auth).await?;
    let response = send(state, request, Some(&token)).await?;
    if response.status() != StatusCode::UNAUTHORIZED {
        return into_json(response).await;
    }
    // The token was revoked or expired early: drop it and retry exactly once.
    state.auth.invalidate(is_user).await;
    let (token, _) = bearer_for(state, request.auth).await?;
    into_json(send(state, request, Some(&token)).await?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_shows_the_shape_of_a_body_and_never_its_text() {
        let body = Some(serde_json::json!({
            "broadcaster_user_id": 11,
            "user_id": 22,
            "duration": 10,
            "permanent": false,
            "reason": "you know what you did",
            "content": "hello world",
            "outcome_id": "01ABC-def",
            "options": ["a", "b"],
            "message": { "id": "x", "content": "secret" }
        }));
        let shape = body_shape(&body);
        for expected in ["broadcaster_user_id=11", "user_id=22", "duration=10", "permanent=false", "reason(21)", "content(11)", "outcome_id=01ABC-def", "options[2]", "message{2}"] {
            assert!(shape.contains(expected), "{shape} lacks {expected}");
        }
        assert!(!shape.contains("hello") && !shape.contains("secret") && !shape.contains("you know"), "{shape}");
        assert_eq!(body_shape(&None), "no body");
    }

    #[test]
    fn error_detail_picks_the_readable_message() {
        assert_eq!(super::error_detail(r#"{"message":"Not enough points"}"#).as_deref(), Some("Not enough points"));
        assert_eq!(super::error_detail(r#"{"status":{"error":true,"message":"Bad nick"}}"#).as_deref(), Some("Bad nick"));
        assert_eq!(super::error_detail("<html>Cloudflare</html>"), None);
        assert_eq!(super::error_detail(r#"{"data":1}"#), None);
        assert_eq!(super::error_detail(r#"{"data":{"type":"INSUFFICIENT_FUNDS"}}"#).as_deref(), Some("INSUFFICIENT_FUNDS"));
        assert_eq!(super::error_detail(r#"{"data":{"type":"<script>"}}"#), None);
    }
}
