//! Song recognition: a short clip of the stream's audio becomes a Shazam fingerprint
//! (adapted from shazamio-core, see algorithm.rs) and is sent to Shazam's own endpoint,
//! the way ShazamIO does. Shazam has no public API, so this can break without notice.

mod algorithm;
mod hanning;
mod signature_format;

use std::sync::LazyLock;
use std::time::{Duration, SystemTime};

use rand::RngCore;
use serde::Serialize;
use serde_json::{json, Value};

use crate::error::{AppError, AppResult};
use algorithm::SignatureGenerator;

/// Shazam answers an app's user agent; a browser's gets the website instead.
const USER_AGENT: &str = "Dalvik/2.1.0 (Linux; U; Android 6.0.1; SM-G920F Build/MMB29K)";
const TIMEOUT: Duration = Duration::from_secs(20);
/// Built once so every recognition reuses its connection pool; a build failure stays an error, not a panic.
static HTTP: LazyLock<Result<reqwest::Client, String>> =
    LazyLock::new(|| reqwest::Client::builder().user_agent(USER_AGENT).timeout(TIMEOUT).build().map_err(|e| e.to_string()));
/// The fingerprint covers 12 s at most: from 15 s up Shazam finds nothing.
const MAX_SAMPLES: usize = 12 * 16_000;
const MIN_SAMPLES: usize = 3 * 16_000;

#[derive(Debug, Serialize)]
pub struct SongMatch {
    title: String,
    artist: String,
    /// The song's page on shazam.com.
    url: Option<String>,
    cover: Option<String>,
    /// The song in Apple Music, from Shazam's own hub of links.
    apple_music: Option<String>,
}

fn uuid() -> String {
    let mut b = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h: String = b.iter().map(|x| format!("{x:02X}")).collect();
    format!("{}-{}-{}-{}-{}", &h[0..8], &h[8..12], &h[12..16], &h[16..20], &h[20..32])
}

/// Shazam lists where to open the song; Apple Music's entry has a plain https link.
fn apple_music_of(track: &Value) -> Option<String> {
    let options = track.pointer("/hub/options")?.as_array()?;
    let apple = options.iter().find(|o| o.get("providername").and_then(Value::as_str) == Some("applemusic"))?;
    apple
        .get("actions")?
        .as_array()?
        .iter()
        .filter_map(|a| a.get("uri").and_then(Value::as_str))
        .find(|uri| uri.starts_with("https://"))
        .map(str::to_owned)
}

fn song_of(answer: &Value) -> Option<SongMatch> {
    let track = answer.get("track")?;
    let text = |v: Option<&Value>| v.and_then(Value::as_str).map(str::to_owned);
    Some(SongMatch {
        title: text(track.get("title"))?,
        artist: text(track.get("subtitle")).unwrap_or_default(),
        url: text(track.get("url")),
        cover: text(track.pointer("/images/coverarthq")).or_else(|| text(track.pointer("/images/coverart"))),
        apple_music: apple_music_of(track),
    })
}

/// The song in a clip of 16 kHz mono 16-bit little-endian audio, or `None` when Shazam doesn't know it.
async fn recognize_clip(pcm: &[u8]) -> AppResult<Option<SongMatch>> {
    let mut samples: Vec<i16> = pcm.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
    if samples.len() < MIN_SAMPLES {
        return Err(AppError::invalid_request("the clip is too short"));
    }
    // The newest audio is what is playing now; Shazam reads the last seconds best.
    samples.drain(..samples.len().saturating_sub(MAX_SAMPLES));

    let started = std::time::Instant::now();
    log::info!("shazam: fingerprinting {:.1} s of audio", samples.len() as f32 / 16_000.0);
    let (uri, samplems) = tokio::task::spawn_blocking(move || {
        let signature = SignatureGenerator::make_signature_from_buffer(samples);
        let samplems = signature.number_samples as u64 * 1000 / signature.sample_rate_hz as u64;
        let uri = signature.encode_to_uri().map_err(|e| AppError::invalid_request(e.to_string()))?;
        Ok::<_, AppError>((uri, samplems))
    })
    .await
    .map_err(|e| AppError::invalid_request(e.to_string()))??;
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let body = json!({
        "timezone": "Europe/Paris",
        "signature": { "uri": uri, "samplems": samplems },
        "timestamp": now,
        "context": {},
        "geolocation": {},
    });
    let url = format!(
        "https://amp.shazam.com/discovery/v5/en-US/GB/iphone/-/tag/{}/{}?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&hubv5minorversion=v5.1&hidelb=true&video=v3",
        uuid(),
        uuid()
    );
    let client = HTTP.as_ref().map_err(|e| AppError::invalid_request(format!("HTTP client: {e}")))?;
    let res = client
        .post(url)
        .header("X-Shazam-Platform", "IPHONE")
        .header("X-Shazam-AppVersion", "14.1.0")
        .header("Accept-Language", "en-US")
        .json(&body)
        .send()
        .await?;
    let status = res.status();
    log::info!("shazam: answered HTTP {status} after {} ms", started.elapsed().as_millis());
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let answer: Value = res.json().await.map_err(|e| AppError::InvalidResponse { message: e.to_string() })?;
    let song = song_of(&answer);
    match &song {
        Some(s) => log::info!("shazam: matched {} - {}", s.artist, s.title),
        None => log::info!("shazam: no match"),
    }
    Ok(song)
}

/// What is playing, from a clip of the stream's audio (raw 16 kHz mono 16-bit little-endian samples).
#[tauri::command]
pub async fn recognize_song(request: tauri::ipc::Request<'_>) -> AppResult<Option<SongMatch>> {
    let tauri::ipc::InvokeBody::Raw(pcm) = request.body() else {
        return Err(AppError::invalid_request("expected raw audio"));
    };
    recognize_clip(pcm).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_match_is_read_from_the_answer() {
        let answer = json!({ "track": { "title": "Blue", "subtitle": "Someone", "url": "https://www.shazam.com/track/1", "images": { "coverart": "https://img/c.jpg" }, "hub": { "options": [{ "providername": "applemusic", "actions": [{ "uri": "music://x" }, { "uri": "https://music.apple.com/a" }] }] } } });
        let song = song_of(&answer).unwrap();
        assert_eq!((song.title.as_str(), song.artist.as_str()), ("Blue", "Someone"));
        assert_eq!(song.cover.as_deref(), Some("https://img/c.jpg"));
        assert_eq!(song.apple_music.as_deref(), Some("https://music.apple.com/a"));
    }

    #[test]
    fn no_track_is_no_match() {
        assert!(song_of(&json!({ "matches": [] })).is_none());
    }

    #[test]
    fn a_uuid_has_the_usual_shape() {
        let id = uuid();
        assert_eq!(id.len(), 36);
        assert_eq!(id.matches('-').count(), 4);
    }

    /// Network. `SHAZAM_PCM=<file>` of 16 kHz mono s16le audio: `cargo test shazam_live -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn shazam_live() {
        let pcm = std::fs::read(std::env::var("SHAZAM_PCM").unwrap()).unwrap();
        let song = recognize_clip(&pcm).await.unwrap();
        println!("{song:?}");
        assert!(song.is_some());
    }
}
