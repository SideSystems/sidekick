//! What the player's tests share. They share the statics too: each uses players of its own.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::Url;

use super::emit::EMIT;
use super::file::FilePlayback;
use super::state::{lock, Live, LIVE};
use crate::native_player::hls::playlist::Variant;
use crate::native_player::mpv::{mpv_options, MpvSession};
use crate::native_player::players::PlayerId;

pub(super) fn variant(height: u32, fps: f64) -> Variant {
    Variant {
        uri: Url::parse("https://example.com/v.m3u8").unwrap(),
        bandwidth: 1,
        height,
        fps,
        name: format!("{height}"),
    }
}

pub(super) fn with_live<T>(player: PlayerId, f: impl FnOnce(&mut Live) -> T) -> T {
    f(lock(&LIVE).get_mut(&player).expect("the player is open"))
}

/// The events of the tests that use a real core.
static SENT: Mutex<Vec<(String, serde_json::Value)>> = Mutex::new(Vec::new());

pub(super) fn record_events() {
    let _ = EMIT.set(Box::new(|_, event, payload| lock(&SENT).push((event.into(), payload))));
}

pub(super) fn sent(player: PlayerId, event: &str) -> Vec<serde_json::Value> {
    let all = lock(&SENT);
    all.iter().filter(|(e, p)| e == event && p["player"] == player).map(|(_, p)| p.clone()).collect()
}

pub(in crate::native_player) fn wait_for(seconds: u64, what: &dyn Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(seconds);
    while !what() {
        assert!(Instant::now() < deadline, "timed out");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// A real core without outputs.
pub(in crate::native_player) fn silent_core() -> Arc<MpvSession> {
    let mut options = mpv_options(crate::browser::VideoDecode::Software);
    options.retain(|(k, _)| *k != "vo");
    options.extend([("vo", "null"), ("ao", "null")]);
    Arc::new(MpvSession::with_options(&options).expect("mpv session"))
}

pub(super) fn file_playback(url: &str, variants: Option<Vec<Variant>>) -> FilePlayback {
    FilePlayback {
        id: 0,
        url: Url::parse(url).unwrap(),
        variants,
        level: None,
        preference: None,
        cap: None,
        start_s: 0.0,
    }
}

/// A silent WAV file of `seconds`.
pub(super) fn wav(name: &str, seconds: u32) -> std::path::PathBuf {
    wav_file(name, 8, &vec![0x80; (WAV_RATE * seconds) as usize])
}

/// A WAV file of `seconds` with a 300 Hz tone at half of full scale.
pub(in crate::native_player) fn tone(name: &str, seconds: u32) -> std::path::PathBuf {
    let step = 300.0 * std::f64::consts::TAU / f64::from(WAV_RATE);
    let samples = (0..WAV_RATE * seconds).map(|i| ((f64::from(i) * step).sin() * 16384.0) as i16);
    wav_file(name, 16, &samples.flat_map(i16::to_le_bytes).collect::<Vec<_>>())
}

const WAV_RATE: u32 = 8000;

/// A mono WAV file with `samples` of `bits` each.
fn wav_file(name: &str, bits: u16, samples: &[u8]) -> std::path::PathBuf {
    let (len, frame) = (samples.len() as u32, bits / 8);
    let mut data = b"RIFF".to_vec();
    data.extend((36 + len).to_le_bytes());
    data.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    data.extend(WAV_RATE.to_le_bytes());
    data.extend((WAV_RATE * u32::from(frame)).to_le_bytes());
    data.extend(frame.to_le_bytes());
    data.extend(bits.to_le_bytes());
    data.extend(b"data");
    data.extend(len.to_le_bytes());
    data.extend(samples);
    let path = std::env::temp_dir().join(format!("sidekick-{}-{name}.wav", std::process::id()));
    std::fs::write(&path, data).unwrap();
    path
}
