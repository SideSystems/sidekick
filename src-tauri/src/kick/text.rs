//! Checks of single values in a path, a query or a body.

use serde_json::Value;

pub(super) fn is_path_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '_' | '%')
}

/// Every `%` starts an escape of two hex digits.
pub(super) fn path_escapes_ok(path: &str) -> bool {
    percent_decode(path).is_some()
}

/// `%XX` escapes to bytes; None on a malformed escape.
pub(super) fn percent_decode(value: &str) -> Option<Vec<u8>> {
    let b = value.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            if !hex.bytes().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    Some(out)
}

/// A category slug as one path segment. Kick has categories whose slug is their name
/// ("Leaf it Alone"), so the segment may carry `%XX` escapes; decoded, it is 1 to 100
/// bytes of UTF-8 with no slash, backslash or control character, and not `.` or `..`.
pub(super) fn is_category_slug(segment: &str) -> bool {
    if !segment.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '%')) {
        return false;
    }
    let Some(bytes) = percent_decode(segment) else { return false };
    let Ok(text) = String::from_utf8(bytes) else { return false };
    (1..=100).contains(&text.len())
        && !text.chars().any(|c| c == '/' || c == '\\' || c.is_control())
        && text != "."
        && text != ".."
}

/// A calendar day: "2026-12-14".
pub(super) fn is_day(value: &str) -> bool {
    let b = value.as_bytes();
    b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub(super) fn is_slug(value: &str) -> bool {
    (1..=40).contains(&value.len()) && value.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

/// e.g. "cs", "en", "pt-br".
pub(super) fn is_language_code(value: &str) -> bool {
    (2..=8).contains(&value.len()) && value.chars().all(|c| c.is_ascii_lowercase() || c == '-')
}

/// A UTC time to the second, as Kick's chat history takes it: "2026-11-02T13:00:00Z".
pub(super) fn is_utc_second(value: &str) -> bool {
    let b = value.as_bytes();
    b.len() == 20
        && b.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            10 => *c == b'T',
            13 | 16 => *c == b':',
            19 => *c == b'Z',
            _ => c.is_ascii_digit(),
        })
}

pub(super) fn short_text(value: Option<&Value>, max_chars: usize) -> bool {
    matches!(value, Some(Value::String(s)) if !s.trim().is_empty() && s.chars().count() <= max_chars)
}

/// A celebration id looks like `chceleb_01M6FECM603ZYRRTE0DGAJF86E`: letters, digits, `-` and `_`.
pub(super) fn is_celebration_id(value: &str) -> bool {
    (1..=64).contains(&value.len()) && value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub(super) fn digits(value: &str, max_len: usize) -> bool {
    (1..=max_len).contains(&value.len()) && value.chars().all(|c| c.is_ascii_digit())
}

/// Kick's opaque cursors (base64 / small JSON).
pub(super) fn is_cursor(value: &str) -> bool {
    !value.is_empty() && value.len() <= 200 && value.chars().all(|c| c.is_ascii_alphanumeric() || "{}\":,_-=+/".contains(c))
}

/// The web-app API routes this app may call, all GETs:
/// - /api/v1/livestreams/featured?language=xx — Home's featured streams;
/// - /api/v1/recommendations/livestreams|categories?lang_code=xx — Home's recommendations (website session);
/// - /api/v1/livestreams/live-totals — streamers and viewers live on Kick right now;
/// - /api/v1/recommendations/channels/similar?lang_code=&channel_ids=&limit= — a channel's similar channels (website session);
/// - /api/v1/analytics/leaderboard/channels?type=gifted_subs&interval=hourly&start_time=&limit= — the hourly gifted subs top;
/// - /api/v1/livestreams?limit=&sort=&category_id=&language=&after= — browse / a category's streams;
/// - /api/v1/chat/{channel id}/history(?start_time=) — recent chat messages, or the few seconds after a past time (a recording's chat);
/// - /api/v1/gamification/users/{user id}/streak — a user's watch streak;
/// - /api/v1/gamification/user/level — the signed-in user's level (website session);
/// - /api/v1/gamification/challenges(?recurrence=&condition_type=) and POST …/{id}/claim — daily rewards;
/// - /api/v1/gamification/collectibles — the signed-in user's collectibles;
/// - /api/v1/drops/campaigns, /api/v1/drops/progress and POST /api/v1/drops/claim — Kick Drops;
/// - /api/v1/events/browse, /api/v1/events/{event}(/streams|/clips) — Kick events (see `events_route_ok`).
/// Kick ids: numeric, or uuid/ulid-like.
pub(super) fn is_id(value: &str) -> bool {
    (1..=64).contains(&value.len()) && value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}
