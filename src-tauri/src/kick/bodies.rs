//! The bodies each writing route accepts: these fields, these ranges, and nothing else.

use serde_json::Value;

use super::text::*;

/// `{"duration": 1–180}` (seconds of the live stream to clip) and nothing else.
/// `{"user_id": number}` and nothing else.
pub(super) fn silenced_add_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && map.get("user_id").is_some_and(|v| v.as_u64().is_some_and(|id| id > 0))
}

/// A chat message as kick.com sends it: `{"content", "type": "message", "message_ref"}`, or with `"type": "reply"` and
/// `"metadata": {"original_message": {"id", "content"}, "original_sender": {"id", "username"}}`.
pub(super) fn chat_send_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let text = |v: Option<&Value>, max: usize| matches!(v, Some(Value::String(s)) if !s.trim().is_empty() && s.len() <= max);
    let common = text(map.get("content"), 2048) && matches!(map.get("message_ref"), Some(Value::String(r)) if digits(r, 20));
    match map.get("type").and_then(Value::as_str) {
        Some("message") => common && map.keys().all(|k| matches!(k.as_str(), "content" | "type" | "message_ref")),
        Some("reply") => {
            let Some(Value::Object(meta)) = map.get("metadata") else { return false };
            let (Some(Value::Object(message)), Some(Value::Object(sender))) = (meta.get("original_message"), meta.get("original_sender")) else {
                return false;
            };
            common
                && map.keys().all(|k| matches!(k.as_str(), "content" | "type" | "message_ref" | "metadata"))
                && meta.len() == 2
                && message.len() == 2
                && matches!(message.get("id"), Some(Value::String(id)) if is_id(id))
                && matches!(message.get("content"), Some(Value::String(c)) if c.len() <= 2048)
                && sender.len() == 2
                && sender.get("id").and_then(Value::as_u64).is_some()
                && text(sender.get("username"), 60)
        }
        _ => false,
    }
}

pub(super) fn clip_initiate_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && map.get("duration").and_then(Value::as_f64).is_some_and(|d| (1.0..=180.0).contains(&d))
}

/// `{"duration", "start_time", "title"}` and nothing else: a trimmed range and a title of at most 100 characters.
pub(super) fn clip_finalize_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let number = |key: &str, min: f64, max: f64| map.get(key).and_then(Value::as_f64).is_some_and(|n| (min..=max).contains(&n));
    map.len() == 3
        && number("duration", 1.0, 180_000.0)
        && number("start_time", 0.0, 100_000_000.0)
        && short_text(map.get("title"), 100)
}

/// `{"banned_username", "permanent": true}` (a ban) or `{"banned_username", "permanent": false, "duration": 1–10080}`
/// (a timeout), plus an optional `reason` of at most 100 characters, and nothing else.
pub(super) fn ban_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let name_ok = matches!(map.get("banned_username"), Some(Value::String(name)) if is_slug(name));
    let reason_ok = match map.get("reason") {
        None | Some(Value::Null) => true,
        Some(Value::String(reason)) => reason.chars().count() <= 100,
        _ => false,
    };
    let kind_ok = match (map.get("permanent").and_then(Value::as_bool), map.get("duration")) {
        (Some(true), None) => true,
        (Some(false), Some(minutes)) => minutes.as_u64().is_some_and(|m| (1..=10_080).contains(&m)),
        _ => false,
    };
    name_ok && reason_ok && kind_ok && map.keys().all(|k| matches!(k.as_str(), "banned_username" | "permanent" | "duration" | "reason"))
}

/// `{"message": {…the chat message as Kick sent it…}, "duration": 1–86400 seconds}` and nothing else.
/// The message is Kick's own object, so only what the pin needs is checked: an id and some text.
pub(super) fn pin_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let duration_ok = map.get("duration").and_then(Value::as_u64).is_some_and(|s| (1..=86_400).contains(&s));
    let message_ok = match map.get("message") {
        Some(Value::Object(message)) => {
            matches!(message.get("id"), Some(Value::String(id)) if is_id(id))
                && matches!(message.get("content"), Some(Value::String(c)) if c.chars().count() <= 1_000)
        }
        _ => false,
    };
    // A chat message is a few hundred bytes; anything big is not one.
    let small = serde_json::to_string(body.unwrap_or(&Value::Null)).is_ok_and(|s| s.len() <= 16 * 1024);
    map.len() == 2 && duration_ok && message_ok && small
}

/// `{"action": "defer" | "dismiss"}`, or `{"action": "consume", "message": text}` (a chat message, 500 characters at most).
pub(super) fn celebration_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    match map.get("action").and_then(Value::as_str) {
        Some("defer" | "dismiss") => map.len() == 1,
        Some("consume") => map.len() == 2 && matches!(map.get("message"), Some(Value::String(m)) if m.chars().count() <= 500),
        _ => false,
    }
}

/// `{"redemption_ids": [1–100 ids]}` and nothing else.
pub(super) fn redemption_ids_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1
        && matches!(map.get("redemption_ids"), Some(Value::Array(ids)) if (1..=100).contains(&ids.len()) && ids.iter().all(|id| matches!(id, Value::String(s) if is_id(s))))
}

/// `{"command": "clear"}` and nothing else (the other chat commands are not wired up).
pub(super) fn clear_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && matches!(map.get("command"), Some(Value::String(c)) if c == "clear")
}

/// `{"command": "host", "parameter": username}` and nothing else: the raid (host) command, for the channel to send its viewers to.
pub(super) fn host_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 2
        && matches!(map.get("command"), Some(Value::String(c)) if c == "host")
        && matches!(map.get("parameter"), Some(Value::String(name)) if is_slug(name))
}

/// `{"title", "options": [2–6 names], "duration", "result_display_duration"}` and nothing else.
pub(super) fn poll_create_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let options_ok = match map.get("options") {
        Some(Value::Array(options)) => (2..=6).contains(&options.len()) && options.iter().all(|o| short_text(Some(o), 50)),
        _ => false,
    };
    let seconds = |key: &str, max: u64| map.get(key).and_then(Value::as_u64).is_some_and(|s| (1..=max).contains(&s));
    map.len() == 4
        && short_text(map.get("title"), 100)
        && options_ok
        && seconds("duration", 1800)
        && seconds("result_display_duration", 1800)
}

/// `{"title", "outcomes": [two names], "duration"}` and nothing else.
pub(super) fn prediction_create_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let outcomes_ok = match map.get("outcomes") {
        Some(Value::Array(outcomes)) => outcomes.len() == 2 && outcomes.iter().all(|o| short_text(Some(o), 25)),
        _ => false,
    };
    map.len() == 3
        && short_text(map.get("title"), 100)
        && outcomes_ok
        && map.get("duration").and_then(Value::as_u64).is_some_and(|s| (1..=1800).contains(&s))
}

/// `{"state": "LOCKED" | "CANCELLED"}` or `{"state": "RESOLVED", "winning_outcome_id": id}`.
pub(super) fn prediction_update_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    match map.get("state").and_then(Value::as_str) {
        Some("LOCKED" | "CANCELLED") => map.len() == 1,
        Some("RESOLVED") => {
            map.len() == 2
                && match map.get("winning_outcome_id") {
                    Some(Value::String(id)) => is_id(id),
                    Some(Value::Number(n)) => n.as_u64().is_some(),
                    _ => false,
                }
        }
        _ => false,
    }
}

/// `{"outcome_id": id, "amount": points}` and nothing else.
pub(super) fn prediction_bet_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let outcome_ok = match map.get("outcome_id") {
        Some(Value::String(id)) => is_id(id),
        Some(Value::Number(n)) => n.as_u64().is_some(),
        _ => false,
    };
    let amount_ok = map.get("amount").and_then(Value::as_u64).is_some_and(|a| (1..=1_000_000_000_000).contains(&a));
    map.len() == 2 && outcome_ok && amount_ok
}

/// `{"enabled": bool}` and nothing else.
pub(super) fn notifications_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && map.get("enabled").is_some_and(Value::is_boolean)
}

/// `{"id": <option id>}` and nothing else.
pub(super) fn poll_vote_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && map.get("id").and_then(Value::as_u64).is_some_and(|id| id < 1_000_000_000)
}

/// `{"reason": "<1 to 1000 chars>"}` and nothing else: a banned viewer's request to be unbanned.
pub(super) fn unban_appeal_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && matches!(map.get("reason"), Some(Value::String(s)) if (1..=1000).contains(&s.trim().chars().count()))
}

/// `{"reward_id": …, "campaign_id": …}` and nothing else.
pub(super) fn drops_claim_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let id_ok = |v: Option<&Value>| match v {
        Some(Value::String(s)) => is_id(s),
        Some(Value::Number(n)) => n.is_u64(),
        _ => false,
    };
    map.len() == 2 && id_ok(map.get("reward_id")) && id_ok(map.get("campaign_id"))
}

/// `{"transaction_id": "<uuid>", "message"?: "<≤500 chars>"}` and nothing else.
pub(super) fn redeem_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let id_ok = matches!(map.get("transaction_id"), Some(Value::String(s)) if is_id(s));
    let message_ok = match map.get("message") {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.chars().count() <= 500,
        _ => false,
    };
    id_ok && message_ok && map.keys().all(|k| k == "transaction_id" || k == "message")
}

/// A chat identity as kick.com saves it: `{"badges": ["<type>", …], "badges_v2": [{"name"}, …], "color": "" | "#rrggbb"}` and nothing else.
pub(super) fn chat_identity_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let word = |v: &Value| matches!(v, Value::String(s) if (1..=60).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | ' ')));
    let badges_ok = matches!(map.get("badges"), Some(Value::Array(items)) if items.len() <= 20 && items.iter().all(word));
    let badges_v2_ok = matches!(map.get("badges_v2"), Some(Value::Array(items)) if items.len() <= 20 && items.iter().all(|item| {
        matches!(item, Value::Object(o) if o.len() == 1 && o.get("name").is_some_and(word))
    }));
    let color_ok = matches!(map.get("color"), Some(Value::String(c)) if c.is_empty() || (c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|d| d.is_ascii_hexdigit())));
    map.len() == 3 && badges_ok && badges_v2_ok && color_ok
}

/// `{"category_id": number}` and nothing else.
pub(super) fn stream_category_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && map.get("category_id").is_some_and(|v| v.as_u64().is_some_and(|id| id > 0))
}

/// `{"stream_title": "<1 to 100 characters>"}` and nothing else.
pub(super) fn stream_title_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1
        && matches!(map.get("stream_title"), Some(Value::String(title)) if (1..=100).contains(&title.chars().count()) && !title.chars().any(char::is_control))
}

/// One or more of `slow_mode` (`duration_seconds` 1 to 120), `followers_only_mode` (`duration_seconds` 1 to a week),
/// `emotes_only_mode` and `subscribers_only_mode`, each `{"enabled": bool}` and nothing else.
pub(super) fn chatroom_settings_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    !map.is_empty()
        && map.iter().all(|(key, value)| {
            let max_seconds: u64 = match key.as_str() {
                "slow_mode" => 120,
                "followers_only_mode" => 604_800,
                "emotes_only_mode" | "subscribers_only_mode" => 0,
                _ => return false,
            };
            let Value::Object(mode) = value else { return false };
            let seconds_ok = match mode.get("duration_seconds") {
                None => true,
                Some(seconds) => max_seconds > 0 && seconds.as_u64().is_some_and(|s| (1..=max_seconds).contains(&s)),
            };
            matches!(mode.get("enabled"), Some(Value::Bool(_))) && seconds_ok && mode.keys().all(|k| k == "enabled" || k == "duration_seconds")
        })
}

/// `{"gift_id": "<id>", "idempotency_key": "<uuid>", "message"?: "<≤500 chars>"}` and nothing else: sending a Kicks gift (it spends money).
pub(super) fn kicks_gift_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let gift_ok = matches!(map.get("gift_id"), Some(Value::String(s)) if is_slug(s));
    let key_ok = matches!(map.get("idempotency_key"), Some(Value::String(s)) if is_id(s) && s.len() >= 8);
    let message_ok = match map.get("message") {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.chars().count() <= 500,
        _ => false,
    };
    gift_ok && key_ok && message_ok && map.keys().all(|k| k == "gift_id" || k == "idempotency_key" || k == "message")
}

/// `{"video_id": "<id>"}`, plus `"position": <whole seconds into the recording>` for a recording or a rewound stream,
/// and nothing else.
pub(super) fn clip_web_initiate_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let position_ok = map.get("position").is_none_or(|p| p.as_u64().is_some_and(|s| s <= 100_000_000));
    matches!(map.get("video_id"), Some(Value::String(id)) if is_id(id)) && position_ok && map.keys().all(|k| k == "video_id" || k == "position")
}

/// `{"title", "trim_start", "trim_duration"}` and nothing else.
pub(super) fn clip_web_finalize_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let number = |key: &str, min: f64, max: f64| map.get(key).and_then(Value::as_f64).is_some_and(|n| (min..=max).contains(&n));
    map.len() == 3
        && number("trim_duration", 1.0, 180_000.0)
        && number("trim_start", 0.0, 100_000_000.0)
        && short_text(map.get("title"), 100)
}

/// `{"client": {"id": <uuid>, "type": "web"}, "capabilities": {"accepted_providers": [...]}}` and nothing else, where the
/// providers are Pusher alone or Pusher and Centrifugo (what kick.com itself sends): the two protocols the chat client speaks.
pub(super) fn realtime_connection_body_ok(body: Option<&Value>) -> bool {
    let Some(body) = body else { return false };
    let client_ok = matches!(
        body.get("client"),
        Some(Value::Object(client)) if client.len() == 2
            && matches!(client.get("id"), Some(Value::String(id)) if is_id(id))
            && client.get("type") == Some(&Value::String("web".into()))
    );
    let capabilities = body.get("capabilities");
    let capabilities_ok = capabilities == Some(&serde_json::json!({ "accepted_providers": [{ "provider": "pusher" }] }))
        || capabilities == Some(&serde_json::json!({ "accepted_providers": [{ "provider": "pusher" }, { "provider": "centrifugo" }] }));
    client_ok && capabilities_ok && body.as_object().is_some_and(|map| map.len() == 2)
}

/// `{"client_id": <uuid>}` and nothing else: the guest token for Kick's Centrifugo chat socket.
pub(super) fn realtime_auth_body_ok(body: Option<&Value>) -> bool {
    matches!(body, Some(Value::Object(map)) if map.len() == 1 && matches!(map.get("client_id"), Some(Value::String(id)) if is_id(id)))
}

/// `{"channel": "private-userfeed.<user id>" | "private-channelpoints-<user id>"}` and nothing else: the token for one of the
/// signed-in user's own realtime channels (go-live alerts, channel points). Chat channels are public and need none.
pub(super) fn realtime_channel_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let Some(Value::String(channel)) = map.get("channel") else { return false };
    let id = channel.strip_prefix("private-userfeed.").or_else(|| channel.strip_prefix("private-channelpoints-"));
    map.len() == 1 && id.is_some_and(|id| digits(id, 12))
}

/// `{"minimum_account_age": {"enabled": bool, "duration_seconds"?: 1 to a year}}` and nothing else.
pub(super) fn account_age_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let Some(Value::Object(age)) = map.get("minimum_account_age") else { return false };
    let seconds_ok = match age.get("duration_seconds") {
        None => true,
        Some(seconds) => seconds.as_u64().is_some_and(|s| (1..=31_536_000).contains(&s)),
    };
    map.len() == 1 && matches!(age.get("enabled"), Some(Value::Bool(_))) && seconds_ok && age.keys().all(|k| k == "enabled" || k == "duration_seconds")
}

/// `{"additions": [{"word", "permission": "PUBLIC"}], "removals": [same]}`, at most 20 words in all, and nothing else.
pub(super) fn banned_words_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    let (Some(Value::Array(additions)), Some(Value::Array(removals))) = (map.get("additions"), map.get("removals")) else { return false };
    let word_ok = |entry: &Value| {
        let Value::Object(word) = entry else { return false };
        word.len() == 2
            && matches!(word.get("word"), Some(Value::String(w)) if (1..=100).contains(&w.chars().count()) && !w.chars().any(char::is_control))
            && matches!(word.get("permission"), Some(Value::String(p)) if p == "PUBLIC")
    };
    map.len() == 2 && additions.len() + removals.len() <= 20 && additions.iter().chain(removals).all(word_ok)
}

/// `{"show_view_count": bool}` and nothing else.
pub(super) fn view_count_body_ok(body: Option<&Value>) -> bool {
    let Some(Value::Object(map)) = body else { return false };
    map.len() == 1 && matches!(map.get("show_view_count"), Some(Value::Bool(_)))
}
