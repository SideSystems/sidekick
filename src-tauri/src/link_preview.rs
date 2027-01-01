//! Titles for chat links to well-known sites, so a chip can say what a link is
//! instead of only its kind. The webview may not call these sites (no CORS, and
//! the CSP allows none), so the native layer asks. Only fixed hosts are
//! contacted: the upstream address is built here from a validated link, never
//! taken from the caller.

use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;

use serde::Serialize;
use serde_json::Value;
use tauri::State;
use url::Url;

use crate::error::{AppError, AppResult};
use crate::AppState;

const TIMEOUT: Duration = Duration::from_secs(8);
const MAX_PAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 200;

/// What a link is called, and who made it.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct LinkPreview {
    pub title: String,
    /// The channel, artist or other maker; a server's online count for Discord.
    pub by: Option<String>,
    /// SoundCloud only: its picture, and the address of SoundCloud's player for it.
    pub artwork: Option<String>,
    pub player: Option<String>,
}

pub(crate) fn clean(text: &str) -> Option<String> {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then(|| text.chars().take(MAX_TEXT_CHARS).collect())
}

fn json_text(value: &Value, key: &str) -> Option<String> {
    clean(value.get(key)?.as_str()?)
}

/// The first segment of a path, for hosts that put an id there.
fn path_segments(url: &Url) -> Vec<&str> {
    url.path_segments().map(|s| s.filter(|p| !p.is_empty()).collect()).unwrap_or_default()
}

fn is_id(text: &str) -> bool {
    (2..=64).contains(&text.len()) && text.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

enum Source {
    /// oEmbed endpoint that answers `{ title, author_name }`.
    OEmbed(&'static str),
    SoundCloud,
    Spotify,
    Discord(String),
}

/// Which site a link is on, when it is one that has a title to read. Everything else is `None`.
fn source(url: &Url) -> Option<Source> {
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    let host = host.strip_prefix("www.").or_else(|| host.strip_prefix("m.")).unwrap_or(&host);
    let segments = path_segments(url);
    match host {
        "youtu.be" | "youtube.com" => Some(Source::OEmbed("https://www.youtube.com/oembed")),
        "tiktok.com" | "vm.tiktok.com" | "vt.tiktok.com" => Some(Source::OEmbed("https://www.tiktok.com/oembed")),
        "soundcloud.com" | "on.soundcloud.com" => Some(Source::SoundCloud),
        "open.spotify.com" => Some(Source::Spotify),
        "discord.gg" => segments.first().filter(|c| segments.len() == 1 && is_id(c)).map(|c| Source::Discord((*c).to_string())),
        "discord.com" => match segments.as_slice() {
            ["invite", code] if is_id(code) => Some(Source::Discord((*code).to_string())),
            _ => None,
        },
        _ => None,
    }
}

/// The named entities a title is likely to hold, and numeric ones ("&#39;", "&#x27;").
pub(crate) fn decode_entities(text: &str) -> String {
    static NUMERIC: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"&#(?:[xX]([0-9a-fA-F]{1,6})|([0-9]{1,7}));").expect("valid regex"));
    let text = NUMERIC.replace_all(text, |caps: &regex::Captures| {
        let code = match (caps.get(1), caps.get(2)) {
            (Some(hex), _) => u32::from_str_radix(hex.as_str(), 16).ok(),
            (_, Some(dec)) => dec.as_str().parse().ok(),
            _ => None,
        };
        code.and_then(char::from_u32).map(String::from).unwrap_or_else(|| caps[0].to_string())
    });
    text.replace("&quot;", "\"").replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

/// The `content` of `<meta property="{property}" content="…">`.
pub(crate) fn meta_content(html: &str, property: &str) -> Option<String> {
    let needle = format!("property=\"{property}\"");
    let at = html.find(&needle)?;
    let tag_start = html[..at].rfind('<')?;
    let tag_end = html[at..].find('>')? + at;
    let tag = &html[tag_start..tag_end];
    let value_start = tag.find("content=\"")? + "content=\"".len();
    let value_len = tag[value_start..].find('"')?;
    clean(&decode_entities(&tag[value_start..value_start + value_len]))
}

/// A Spotify page's title and, for a track or album, its artist (the description starts with it: "Artist · Album · Song · 1987").
fn spotify_preview(html: &str, kind: &str) -> Option<LinkPreview> {
    let title = meta_content(html, "og:title")?;
    let title = title.split(" - Album by ").next().unwrap_or(&title);
    let title = title.strip_suffix(" | Spotify").unwrap_or(title);
    let by = (kind == "track" || kind == "album")
        .then(|| meta_content(html, "og:description"))
        .flatten()
        .and_then(|d| d.split(" · ").next().and_then(clean));
    Some(LinkPreview { title: clean(title)?, by, ..Default::default() })
}

/// SoundCloud's oEmbed answer. The player's address is built here around the `api.soundcloud.com` one it names, which share links only
/// lead to and which carries a private track's secret.
fn soundcloud_preview(body: &Value) -> Option<LinkPreview> {
    static SRC: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"src="(https://w\.soundcloud\.com/player/[^"]*)""#).expect("valid regex"));
    let by = json_text(body, "author_name");
    let title = json_text(body, "title")?;
    let title = by.as_ref().and_then(|by| title.strip_suffix(&format!(" by {by}"))).unwrap_or(&title).to_string();
    let https = |text: &str| Url::parse(text).ok().filter(|u| u.scheme() == "https" && u.port().is_none());
    let artwork = body["thumbnail_url"].as_str().and_then(https).filter(|u| u.host_str().is_some_and(|h| h.ends_with(".sndcdn.com")));
    let player = SRC
        .captures(body["html"].as_str().unwrap_or_default())
        .and_then(|c| Url::parse(&decode_entities(&c[1])).ok())
        .and_then(|u| u.query_pairs().find(|(key, _)| key == "url").and_then(|(_, sound)| https(&sound)))
        .filter(|u| u.host_str() == Some("api.soundcloud.com"))
        .and_then(|sound| {
            let options = [("url", sound.as_str()), ("auto_play", "false"), ("visual", "false"), ("show_comments", "false"), ("color", "#ff5500")];
            Url::parse_with_params("https://w.soundcloud.com/player/", options).ok()
        });
    Some(LinkPreview { title, by, artwork: artwork.map(String::from), player: player.map(String::from) })
}

fn discord_preview(invite: &Value) -> Option<LinkPreview> {
    let title = json_text(invite.get("guild")?, "name")?;
    let online = invite.get("approximate_presence_count").and_then(Value::as_u64).map(|n| format!("{n} online"));
    Some(LinkPreview { title, by: online, ..Default::default() })
}

/// The title of a YouTube, TikTok, Spotify, SoundCloud or Discord-invite link, or `None` when the site has none to give.
#[tauri::command]
pub async fn link_preview(state: State<'_, AppState>, link: String) -> AppResult<Option<LinkPreview>> {
    let url = Url::parse(&link).map_err(|_| AppError::invalid_request("not a link"))?;
    let source = source(&url).ok_or_else(|| AppError::invalid_request("no preview for this site"))?;

    let preview = match source {
        Source::OEmbed(endpoint) => {
            let response = state.http.get(endpoint).query(&[("format", "json"), ("url", url.as_str())]).timeout(TIMEOUT).send().await?;
            if !response.status().is_success() {
                return Ok(None);
            }
            let body: Value = response.json().await?;
            json_text(&body, "title").map(|title| LinkPreview { title, by: json_text(&body, "author_name"), ..Default::default() })
        }
        Source::SoundCloud => {
            let query = [("format", "json"), ("url", url.as_str())];
            let response = state.http.get("https://soundcloud.com/oembed").query(&query).timeout(TIMEOUT).send().await?;
            if !response.status().is_success() {
                return Ok(None);
            }
            soundcloud_preview(&response.json().await?)
        }
        Source::Spotify => {
            let segments = path_segments(&url);
            // A locale prefix ("intl-cz") may come first; the page itself is always fetched from the canonical path.
            let rest: Vec<&str> = segments.iter().copied().skip_while(|s| s.starts_with("intl-")).collect();
            let [kind, id] = rest.as_slice() else { return Ok(None) };
            if !is_id(id) || !matches!(*kind, "track" | "album" | "artist" | "playlist" | "episode" | "show" | "user") {
                return Ok(None);
            }
            let response = state.http.get(format!("https://open.spotify.com/{kind}/{id}")).timeout(TIMEOUT).send().await?;
            if !response.status().is_success() {
                return Ok(None);
            }
            let bytes = response.bytes().await?;
            if bytes.len() > MAX_PAGE_BYTES {
                return Ok(None);
            }
            spotify_preview(&String::from_utf8_lossy(&bytes), kind)
        }
        Source::Discord(code) => {
            let response = state
                .http
                .get(format!("https://discord.com/api/v10/invites/{code}"))
                .query(&[("with_counts", "true")])
                .timeout(TIMEOUT)
                .send()
                .await?;
            if !response.status().is_success() {
                return Ok(None);
            }
            discord_preview(&response.json().await?)
        }
    };
    Ok(preview)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kind(link: &str) -> Option<&'static str> {
        match source(&Url::parse(link).ok()?)? {
            Source::OEmbed(_) => Some("oembed"),
            Source::SoundCloud => Some("soundcloud"),
            Source::Spotify => Some("spotify"),
            Source::Discord(_) => Some("discord"),
        }
    }

    #[test]
    fn accepts_only_known_hosts_over_https() {
        assert_eq!(kind("https://youtu.be/dQw4w9WgXcQ"), Some("oembed"));
        assert_eq!(kind("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), Some("oembed"));
        assert_eq!(kind("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"), Some("spotify"));
        assert_eq!(kind("https://m.soundcloud.com/forss/flickermood"), Some("soundcloud"));
        assert_eq!(kind("https://on.soundcloud.com/abcde"), Some("soundcloud"));
        assert_eq!(kind("https://discord.gg/minecraft"), Some("discord"));
        assert_eq!(kind("https://discord.com/invite/minecraft"), Some("discord"));
        assert_eq!(kind("http://youtu.be/dQw4w9WgXcQ"), None);
        assert_eq!(kind("https://youtube.com.evil.com/watch?v=x"), None);
        assert_eq!(kind("https://evil.com/youtube.com"), None);
        assert_eq!(kind("https://user@youtu.be/dQw4w9WgXcQ"), None);
        assert_eq!(kind("https://youtu.be:8443/dQw4w9WgXcQ"), None);
        assert_eq!(kind("https://discord.com/api/v10/users/@me"), None);
    }

    #[test]
    fn reads_a_spotify_track() {
        let html = r#"<meta property="og:title" content="Never Gonna Give You Up"/><meta property="og:description" content="Rick Astley · Whenever You Need Somebody · Song · 1987"/>"#;
        assert_eq!(
            spotify_preview(html, "track"),
            Some(LinkPreview { title: "Never Gonna Give You Up".into(), by: Some("Rick Astley".into()), ..Default::default() })
        );
    }

    #[test]
    fn reads_a_spotify_album_and_playlist() {
        let album = r#"<meta property="og:title" content="The Dark Side of the Moon - Album by Pink Floyd | Spotify"><meta property="og:description" content="Pink Floyd · album · 1973 · 10 songs">"#;
        assert_eq!(
            spotify_preview(album, "album"),
            Some(LinkPreview { title: "The Dark Side of the Moon".into(), by: Some("Pink Floyd".into()), ..Default::default() })
        );
        let playlist = r#"<meta property="og:title" content="Today&#x27;s Top Hits"><meta property="og:description" content="The hottest 50. Cover: ASHE">"#;
        assert_eq!(spotify_preview(playlist, "playlist"), Some(LinkPreview { title: "Today's Top Hits".into(), by: None, ..Default::default() }));
    }

    #[test]
    fn reads_a_soundcloud_track_and_plays_only_soundcloud() {
        let answer = |sound: &str, artwork: &str| {
            serde_json::json!({
                "title": "Flickermood by Forss", "author_name": "Forss", "thumbnail_url": artwork,
                "html": format!(r#"<iframe src="https://w.soundcloud.com/player/?visual=true&url={sound}&show_artwork=true"></iframe>"#),
            })
        };
        let found = soundcloud_preview(&answer("https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F293%3Fsecret_token%3Ds-a", "https://i1.sndcdn.com/a.jpg")).unwrap();
        assert_eq!((found.title.as_str(), found.by.as_deref()), ("Flickermood", Some("Forss")));
        assert_eq!(found.artwork.as_deref(), Some("https://i1.sndcdn.com/a.jpg"));
        let player = found.player.unwrap();
        assert!(player.starts_with("https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F293%3Fsecret_token%3Ds-a&auto_play=false"), "{player}");

        let other = soundcloud_preview(&answer("https%3A%2F%2Fevil.example%2F1", "https://evil.example/a.jpg")).unwrap();
        assert_eq!((other.artwork, other.player), (None, None));
    }

    #[test]
    fn reads_a_discord_invite() {
        let invite: Value = serde_json::json!({ "guild": { "name": "MINECRAFT" }, "approximate_presence_count": 576254 });
        assert_eq!(discord_preview(&invite), Some(LinkPreview { title: "MINECRAFT".into(), by: Some("576254 online".into()), ..Default::default() }));
    }
}
