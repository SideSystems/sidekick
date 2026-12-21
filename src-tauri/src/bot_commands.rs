//! The public command lists of a streamer's chat bots, for the commands button and the `!` suggestions. Botrix sends no CORS
//! header (the webview cannot ask it), so the services are asked from here, at fixed addresses, and only the answer's JSON goes
//! back; the webview checks its shape. Nothing here is signed in or written: these are the lists the bots publish on their web pages.

use std::time::Duration;

use serde_json::Value;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;

const TIMEOUT: Duration = Duration::from_secs(6);
const MAX_BODY_BYTES: usize = 1024 * 1024;
const BOTRIX_COMMANDS: &str = "https://botrix.live/api/public/commands";
const STREAMELEMENTS: &str = "https://api.streamelements.com/kappa/v2";

/// botti2K's command list for a channel; `slug` is a valid channel name (see `valid_slug`), so it can't change the address.
fn botti2k_url(slug: &str) -> String {
    format!("https://botti2k.com/{}/commands.json", slug.to_ascii_lowercase())
}

/// A Kick channel slug as it goes into an address: letters, digits, "_" and "-".
fn valid_slug(slug: &str) -> bool {
    (1..=40).contains(&slug.len()) && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// StreamElements' own channel id: 24 hex characters.
fn valid_channel_id(id: &str) -> bool {
    id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

/// The id of a StreamElements channel answer, when it is the Kick channel with this Kick user id. The lookup is by name across
/// Twitch and Kick, so the same name can be somebody else's channel on another platform.
fn channel_id_of(channel: &Value, kick_user_id: u64) -> Option<String> {
    if channel.get("provider")?.as_str()? != "kick" {
        return None;
    }
    let owner = match channel.get("providerId")? {
        Value::String(s) => s.parse::<u64>().ok()?,
        Value::Number(n) => n.as_u64()?,
        _ => return None,
    };
    let id = channel.get("_id")?.as_str()?;
    (owner == kick_user_id && valid_channel_id(id)).then(|| id.to_owned())
}

/// The JSON of `request`'s answer; `None` for 404 (no such channel), an error for any other failure.
async fn json_of(request: reqwest::RequestBuilder) -> AppResult<Option<Value>> {
    let response = request.timeout(TIMEOUT).send().await?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_BODY_BYTES {
        return Err(AppError::InvalidResponse { message: "the list is too large".into() });
    }
    serde_json::from_slice(&bytes).map(Some).map_err(|e| AppError::InvalidResponse { message: e.to_string() })
}

/// What Botrix lists for the channel: an array of `{ cmd, msg, mods }`, or `{ "error": true }` when it does not know the channel.
#[tauri::command]
pub async fn botrix_commands(state: State<'_, AppState>, slug: String) -> AppResult<Option<Value>> {
    if !valid_slug(&slug) {
        return Err(AppError::invalid_request("not a channel name"));
    }
    json_of(state.http.get(BOTRIX_COMMANDS).query(&[("user", slug.as_str()), ("platform", "kick")])).await
}

/// What StreamElements lists for the channel: an array of commands, or `None` when it has no Kick channel with this name and
/// owner (`kick_user_id` is the channel's Kick user id).
#[tauri::command]
pub async fn streamelements_commands(state: State<'_, AppState>, slug: String, kick_user_id: u64) -> AppResult<Option<Value>> {
    if !valid_slug(&slug) {
        return Err(AppError::invalid_request("not a channel name"));
    }
    let Some(channel) = json_of(state.http.get(format!("{STREAMELEMENTS}/channels/{slug}"))).await? else {
        return Ok(None);
    };
    let Some(id) = channel_id_of(&channel, kick_user_id) else {
        return Ok(None);
    };
    json_of(state.http.get(format!("{STREAMELEMENTS}/bot/commands/{id}/public"))).await
}

/// What botti2K lists for the channel: `{ "channel": {…}, "commands": [{ triggers, type, response | description }] }`, or `None` (404)
/// for a channel that has no botti2K.
#[tauri::command]
pub async fn botti2k_commands(state: State<'_, AppState>, slug: String) -> AppResult<Option<Value>> {
    if !valid_slug(&slug) {
        return Err(AppError::invalid_request("not a channel name"));
    }
    json_of(state.http.get(botti2k_url(&slug))).await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn slugs_are_plain_names() {
        assert!(valid_slug("rivercat"));
        assert!(valid_slug("some-one_9"));
        assert!(!valid_slug(""));
        assert!(!valid_slug("a/b"));
        assert!(!valid_slug("a?x=1"));
        assert!(!valid_slug("..%2f"));
        assert!(!valid_slug(&"a".repeat(41)));
    }

    #[test]
    fn botti2k_address_is_the_channels_commands_json() {
        assert_eq!(botti2k_url("rivercat"), "https://botti2k.com/rivercat/commands.json");
        assert_eq!(botti2k_url("Some-One_9"), "https://botti2k.com/some-one_9/commands.json");
    }

    #[test]
    fn accepts_only_the_kick_channel_of_that_user() {
        let kick = json!({ "_id": "6933736c51e205f725d014ed", "provider": "kick", "providerId": "2491431" });
        assert_eq!(channel_id_of(&kick, 2491431).as_deref(), Some("6933736c51e205f725d014ed"));
        assert_eq!(channel_id_of(&kick, 1), None);
        let twitch = json!({ "_id": "5b62356e6f66ad3de89066a7", "provider": "twitch", "providerId": "2491431" });
        assert_eq!(channel_id_of(&twitch, 2491431), None);
        let numeric = json!({ "_id": "6933736c51e205f725d014ed", "provider": "kick", "providerId": 2491431 });
        assert_eq!(channel_id_of(&numeric, 2491431).as_deref(), Some("6933736c51e205f725d014ed"));
    }

    #[test]
    fn rejects_an_id_that_could_change_the_address() {
        let odd = json!({ "_id": "../../admin", "provider": "kick", "providerId": "7" });
        assert_eq!(channel_id_of(&odd, 7), None);
        assert_eq!(channel_id_of(&json!({}), 7), None);
    }
}
