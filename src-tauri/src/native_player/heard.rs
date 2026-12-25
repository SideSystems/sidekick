//! What a player just played, as the audio song recognition needs. mpv keeps the last seconds in its demuxer cache: they are
//! written to a temporary file and decoded by a second, silent core. The playing core only copies its cache, so playback goes
//! on undisturbed, and its volume and mute don't matter.

use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use super::mpv::MpvSession;

/// 16 kHz mono, 16 bits a sample.
const BYTES_PER_SECOND: f64 = 16_000.0 * 2.0;
/// Decoding takes well under a second; this is for a decoder that hangs.
const DECODE_LIMIT: Duration = Duration::from_secs(5);
const DECODE_POLL: Duration = Duration::from_millis(5);

/// Up to the last `seconds` that `core` played, as 16 kHz mono 16-bit little-endian samples. Blocks for a moment: not for the
/// main thread.
pub fn last_seconds(core: &MpvSession, seconds: f64) -> Result<Vec<u8>, String> {
    let now: f64 = core.get("time-pos").and_then(|t| t.parse().ok()).ok_or("nothing is playing")?;
    // Holds the stream itself, so it goes away with this call.
    let dir = tempfile::tempdir().map_err(|e| format!("no temporary directory: {e}"))?;
    let dump = dir.path().join("heard.mkv");
    core.command(&["dump-cache", &(now - seconds).max(0.0).to_string(), &now.to_string(), text(&dump)?])?;
    let mut pcm = decode(&dump, &dir.path().join("heard.pcm"))?;
    // The dump starts at a keyframe, so it may be longer.
    let wanted = (seconds * BYTES_PER_SECOND) as usize & !1;
    pcm.drain(..pcm.len().saturating_sub(wanted));
    Ok(pcm)
}

/// The sound of the file `dump`, by way of the file `pcm`. Empty when there is none in it: a dump of a stream's first moment.
fn decode(dump: &Path, pcm: &Path) -> Result<Vec<u8>, String> {
    let decoder = MpvSession::with_options(&[
        ("vid", "no"),
        ("sid", "no"),
        ("ao", "pcm"),
        ("ao-pcm-waveheader", "no"),
        ("ao-pcm-file", text(pcm)?),
        ("audio-format", "s16"),
        ("audio-samplerate", "16000"),
        ("audio-channels", "mono"),
        ("untimed", "yes"),
        ("terminal", "no"),
        ("idle", "yes"),
        ("keep-open", "yes"),
    ])?;
    let (failed, failure) = mpsc::channel();
    decoder.on_failed(Box::new(move |_| {
        let _ = failed.send(());
    }));
    decoder.load(text(dump)?, 1)?;
    let started = Instant::now();
    while decoder.state().eof_reached != Some(true) {
        if failure.recv_timeout(DECODE_POLL).is_ok() {
            return Ok(Vec::new());
        }
        if started.elapsed() > DECODE_LIMIT {
            return Err("decoding what was heard took too long".into());
        }
    }
    // Only this writes the last samples to the file.
    decoder.shutdown();
    std::fs::read(pcm).map_err(|e| format!("no decoded sound: {e}"))
}

fn text(path: &Path) -> Result<&str, String> {
    path.to_str().ok_or_else(|| "the temporary directory is not UTF-8".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::ffi;
    use crate::native_player::player::fixtures::{silent_core, tone, wait_for};

    #[test]
    fn hands_out_the_last_seconds_also_when_muted() {
        if ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        let core = silent_core();
        core.set("mute", "yes").unwrap();
        core.set("speed", "20").unwrap();
        let path = tone("heard", 60);
        core.load(path.to_str().unwrap(), 1).unwrap();
        wait_for(10, &|| core.get("time-pos").and_then(|t| t.parse::<f64>().ok()).is_some_and(|t| t > 15.0));

        let pcm = last_seconds(&core, 12.0).unwrap();
        assert_eq!(pcm.len(), 12 * 16_000 * 2);
        let peak = pcm.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]).unsigned_abs()).max().unwrap();
        assert!((14_000..19_000).contains(&peak), "{peak}");
        assert_eq!(core.get("mute").as_deref(), Some("yes"));
        assert_eq!(core.get("pause").as_deref(), Some("no"));
        core.shutdown();
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn a_dump_that_cannot_be_opened_is_no_sound() {
        if ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("heard.mkv");
        std::fs::write(&path, b"no media").unwrap();
        assert_eq!(decode(&path, &dir.path().join("heard.pcm")).unwrap(), Vec::<u8>::new());
    }

    #[test]
    fn nothing_loaded_is_an_error() {
        if ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        assert!(last_seconds(&silent_core(), 12.0).is_err());
    }
}
