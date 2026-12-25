//! Tests over the whole controller, most of them with a real, silent mpv core.

use std::sync::Arc;
use std::time::Instant;

use super::emit::{ENDED, FAILED, NEEDS_NEW_SOURCE, STATE};
use super::events::{attach, file_failed};
use super::file::{file_found, file_is_opening, file_of, file_session, repeat, FilePlayback};
use super::fixtures::{file_playback, record_events, sent, silent_core, tone, variant, wait_for, wav, with_live};
use super::state::{core_of, lock, set_session, Playback, Sound, LIVE, LOOPS, PLAYBACK, PLAYERS, SOUND};
use super::stream::{start, Source};
use super::*;
use crate::native_player::hls::loader::StartAt;
use crate::native_player::loop_range::LoopRange;
use crate::native_player::owner::own;
use crate::native_player::{ffi, file_source};

#[test]
fn sound_sent_before_the_open_is_kept_per_player() {
    set(911, None, Some(30.0), Some(true), None, None).unwrap();
    set(912, None, Some(80.0), None, None, None).unwrap();
    set(911, None, None, Some(false), None, Some(Fit::Zoom)).unwrap();
    let sound = |player| lock(&SOUND).get(&player).cloned();
    assert_eq!(sound(911), Some(Sound { volume: 30.0, ..Sound::default() }));
    assert_eq!(sound(912), Some(Sound { volume: 80.0, ..Sound::default() }));
    close(911).unwrap();
    assert_eq!(sound(911), None);
    assert!(sound(912).is_some(), "closing a player leaves the others");
    close(912).unwrap();
}

#[test]
fn only_an_open_player_was_heard() {
    assert!(heard(931, 12.0).is_err());
    let not_seconds = |seconds| heard(931, seconds).is_err_and(|e| e.contains("seconds"));
    assert!(not_seconds(f64::NAN) && not_seconds(0.0) && not_seconds(61.0));
}

#[test]
fn a_reused_core_does_not_hand_out_the_last_players_sound() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    // In a window of its own: the other tests' cores come and go in the first one.
    let player = own("heard-test", 1).unwrap();
    let core = silent_core();
    lock(&PLAYERS).take(player, || Ok(core.clone())).unwrap();
    let path = tone("reused", 60);
    core.set("speed", "20").unwrap();
    core.load(path.to_str().unwrap(), file_session(player, None)).unwrap();
    wait_for(10, &|| core.get("time-pos").and_then(|t| t.parse::<f64>().ok()).is_some_and(|t| t > 5.0));
    // Not reported as this player's yet.
    assert!(heard(player, 4.0).is_err());
    with_live(player, |live| live.others_file = false);
    assert_eq!(heard(player, 4.0).unwrap().len(), 4 * 16_000 * 2);
    // Stopped, nothing plays.
    set_session(player, 0);
    assert!(heard(player, 4.0).is_err());

    lock(&LIVE).remove(&player);
    lock(&PLAYERS).clear_window(slot_of(player));
    core.shutdown();
    std::fs::remove_file(path).ok();
}

#[test]
fn requests_before_the_playlist_arrives_are_kept_and_a_closed_player_drops_it() {
    let id = file_session(915, None);
    let file = FilePlayback { id, ..file_playback("https://example.com/m.m3u8", None) };
    lock(&PLAYBACK).insert(915, Playback::File(file));
    seek(915, 61.5).unwrap();
    set_quality(915, Some(720), None).unwrap();
    {
        let mut playbacks = lock(&PLAYBACK);
        let file = file_of(&mut playbacks, 915).unwrap();
        assert_eq!((file.start_s, file.preference, file.id), (61.5, Some(720), id));
    }
    assert!(seek_wall(915, 1).is_err() && go_live(915).is_err());
    // An older request's playlist, then this one's after the close.
    file_found(915, id - 1, Ok(vec![variant(720, 60.0)]));
    assert!(file_of(&mut lock(&PLAYBACK), 915).unwrap().variants.is_none());
    stop_player(915).unwrap();
    file_found(915, id, Ok(vec![variant(720, 60.0)]));
    assert!(!lock(&PLAYBACK).contains_key(&915) && !lock(&LIVE).contains_key(&915));
    assert!(seek(915, 1.0).is_err());
}

#[test]
fn a_file_ends_once_and_the_next_one_does_not_report_its_time() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    record_events();
    let core = silent_core();
    attach(&core, 916);
    let (first, second) = (wav("first", 2), wav("second", 50));
    core.set("start", "1.5").unwrap();
    core.load(first.to_str().unwrap(), file_session(916, None)).unwrap();
    wait_for(5, &|| !sent(916, ENDED).is_empty());
    assert_eq!(sent(916, STATE).last().unwrap()["eofReached"], true);

    let before = sent(916, STATE).len();
    core.set("start", "20").unwrap();
    core.set("pause", "no").unwrap();
    core.load(second.to_str().unwrap(), file_session(916, None)).unwrap();
    let new_states = || sent(916, STATE).split_off(before);
    wait_for(5, &|| new_states().iter().any(|s| s["timePos"].as_f64().is_some_and(|t| t > 20.2)));
    for state in new_states() {
        assert!(state["duration"].is_null() || state["duration"] == 50.0, "{state}");
        assert!(state["timePos"].as_f64().is_none_or(|t| t >= 19.9), "{state}");
        assert_ne!(state["eofReached"], true, "{state}");
    }
    assert_eq!(sent(916, ENDED).len(), 1);
    assert_eq!(sent(916, FAILED).len(), 0);

    // A file that can't be opened; an older one's failure is not this one's.
    let missing = first.with_extension("missing");
    core.load(missing.to_str().unwrap(), 1).unwrap();
    core.load(second.to_str().unwrap(), file_session(916, None)).unwrap();
    wait_for(5, &|| !file_is_opening(916));
    assert_eq!(sent(916, FAILED).len(), 0);
    core.load(missing.to_str().unwrap(), file_session(916, None)).unwrap();
    wait_for(5, &|| !sent(916, FAILED).is_empty());
    // For a live stream it means nothing here.
    set_session(916, 1);
    file_failed(916, 1);
    assert_eq!(sent(916, FAILED).len(), 1);
    core.shutdown();
    lock(&LIVE).remove(&916);
    for path in [first, second] {
        std::fs::remove_file(path).ok();
    }
}

#[test]
fn a_live_stream_gets_the_core_as_it_was_before_the_file() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    let core = silent_core();
    let live = file_source::live_properties();
    // mpv's own default for tls-verify depends on its version.
    let values = || -> Vec<_> {
        live.iter().filter(|(name, _)| *name != "tls-verify").map(|(name, _)| (*name, core.get(name))).collect()
    };
    let fresh = values();
    let looping = [("loop-file", "inf".into()), ("ab-loop-a", "1".into()), ("ab-loop-b", "2".into())];
    for (name, value) in file_source::file_properties(20.0, Some("/etc/ssl/ca-bundle.pem")).into_iter().chain(looping) {
        core.set(name, &value).unwrap();
    }
    assert!(values().iter().zip(&fresh).all(|(file, fresh)| file != fresh), "{:?}", values());
    for (name, value) in &live {
        core.set(name, value).unwrap();
    }
    assert_eq!(values(), fresh);
}

#[test]
fn a_playlist_that_cannot_be_read_fails() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    record_events();
    let core = silent_core();
    attach(&core, 918);
    // Its segments are not https, so lavf gives up; mpv's own playlist reader would then play them one by one.
    let path = std::env::temp_dir().join(format!("sidekick-{}.m3u8", std::process::id()));
    let segments = "#EXTINF:2,\nmissing-1.ts\n#EXTINF:2,\nmissing-2.ts\n";
    std::fs::write(&path, format!("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n{segments}#EXT-X-ENDLIST\n")).unwrap();
    for (name, value) in file_source::file_properties(0.0, None) {
        core.set(name, &value).unwrap();
    }
    core.load(path.to_str().unwrap(), file_session(918, None)).unwrap();
    wait_for(5, &|| sent(918, FAILED).len() == 1);
    assert_eq!(core.get("playlist/count").as_deref(), Some("1"), "mpv took the segments for files");

    // Should mpv read it as a list of files after all, that is a failure too.
    core.set("demuxer", "").unwrap();
    core.load(path.to_str().unwrap(), file_session(918, None)).unwrap();
    wait_for(5, &|| sent(918, FAILED).len() == 2);
    core.shutdown();
    lock(&LIVE).remove(&918);
    std::fs::remove_file(path).ok();
}

/// `keepaspect` and `panscan`.
fn picture_size(core: &MpvSession) -> (String, f64) {
    (core.get("keepaspect").unwrap(), core.get("panscan").unwrap().parse().unwrap())
}

#[test]
fn mpv_takes_every_fit_while_it_runs() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    let core = silent_core();
    for (fit, keepaspect, panscan) in [(Fit::Zoom, "yes", 1.0), (Fit::Fill, "no", 0.0), (Fit::Fit, "yes", 0.0)] {
        set_fit(&core, fit).unwrap();
        assert_eq!(picture_size(&core), (keepaspect.to_string(), panscan), "{fit:?}");
    }
}

/// The commands and events of one window's page never reach another window's players.
#[test]
fn closing_a_windows_players_keeps_the_others_sound() {
    let (a, b) = (own("pip-closing", 1).unwrap(), own("pip-staying", 1).unwrap());
    for player in [a, b] {
        set(player, None, Some(30.0), None, None, None).unwrap();
        set_loop(player, LoopRange::All).unwrap();
    }
    close_all("pip-closing").unwrap();
    assert!(!lock(&SOUND).contains_key(&a) && !lock(&LOOPS).contains_key(&a));
    assert!(lock(&SOUND).contains_key(&b) && lock(&LOOPS).contains_key(&b));
    close_all("a window without players").unwrap();
    close_all("pip-staying").unwrap();
    assert!(!lock(&SOUND).contains_key(&b));
}

#[test]
fn zero_is_refused_before_anything_is_kept() {
    assert_eq!(core_for(0).err().as_deref(), Some("0 is not a player ID"));
    assert!(!lock(&LIVE).contains_key(&0));
}

/// Without a surface: only the registry and mpv.
#[test]
fn a_stopped_players_core_is_silent_and_goes_to_the_next_player() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    record_events();
    let file = wav("handover", 30);
    let (first, second) = (silent_core(), silent_core());
    for (player, core) in [(921, &first), (922, &second)] {
        lock(&PLAYERS).take(player, || Ok(core.clone())).unwrap();
        attach(core, player);
        core.load(file.to_str().unwrap(), file_session(player, None)).unwrap();
    }
    let playing = |player| sent(player, STATE).last().is_some_and(|s| s["timePos"].as_f64().is_some_and(|t| t > 0.0));
    // Both at once.
    wait_for(5, &|| playing(921) && playing(922));

    stop_player(921).unwrap();
    assert!(!lock(&LIVE).contains_key(&921) && core_of(921).is_none());
    wait_for(5, &|| first.get("idle-active").as_deref() == Some("yes"));
    let before = sent(922, STATE).len();
    wait_for(5, &|| sent(922, STATE).len() > before);
    let told = sent(921, STATE).len();
    first.set("volume", "12").unwrap();
    let next = lock(&PLAYERS).take(923, || Err("must reuse the core".into())).unwrap();
    assert!(Arc::ptr_eq(&next, &first));
    assert_eq!(sent(921, STATE).len(), told, "a stopped player hears nothing");

    // 922's becomes the spare; 923's is one too many and is let go of.
    stop_player(922).unwrap();
    drop(next);
    stop_player(923).unwrap();
    assert!(lock(&PLAYERS).ids().is_empty());
    assert_eq!((Arc::strong_count(&first), Arc::strong_count(&second)), (1, 2));
    lock(&PLAYERS).clear_window(0);
    std::fs::remove_file(file).ok();
}

/// The CDN may refuse the segments of a part Twitch muted. `SIDEKICK_TEST_MUTED_AT`: the second it starts at.
#[test]
#[ignore = "needs a system libmpv, the network and a signed address in SIDEKICK_TEST_RECORDING"]
fn plays_through_a_muted_part_of_a_real_recording() {
    let raw = std::env::var("SIDEKICK_TEST_RECORDING").expect("SIDEKICK_TEST_RECORDING");
    let at: f64 = std::env::var("SIDEKICK_TEST_MUTED_AT").expect("SIDEKICK_TEST_MUTED_AT").parse().unwrap();
    let url = file_source::allowed_file_url(&raw).expect("a recording");
    let variants = tauri::async_runtime::block_on(file_source::fetch_variants(&url)).expect("playlist");

    record_events();
    let core = silent_core();
    lock(&PLAYERS).take(918, || Ok(core.clone())).unwrap();
    attach(&core, 918);
    let id = file_session(918, None);
    lock(&PLAYBACK).insert(918, Playback::File(FilePlayback { id, start_s: at - 8.0, ..file_playback(&raw, None) }));
    file_found(918, id, Ok(variants));
    let time = || sent(918, STATE).last().and_then(|s| s["timePos"].as_f64()).unwrap_or(0.0);
    let t = Instant::now();
    wait_for(50, &|| time() > at + 12.0 || !sent(918, FAILED).is_empty());
    eprintln!("at {} s after {:?}, failed: {}", time() - at, t.elapsed(), !sent(918, FAILED).is_empty());

    stop_player(918).unwrap();
    lock(&PLAYERS).clear_window(0);
    core.shutdown();
}

#[test]
#[ignore = "needs a system libmpv, the network and a live stream's Usher address in SIDEKICK_TEST_TWITCH"]
fn plays_a_real_twitch_stream() {
    let raw = std::env::var("SIDEKICK_TEST_TWITCH").expect("SIDEKICK_TEST_TWITCH");
    let master_url = crate::native_player::https_url(&raw).expect("an address");

    record_events();
    let core = silent_core();
    crate::native_player::protocol::register(&core).unwrap();
    lock(&PLAYERS).take(924, || Ok(core.clone())).unwrap();
    attach(&core, 924);
    for (name, value) in file_source::live_properties() {
        core.set(name, &value).unwrap();
    }
    let source = Source { master_url, recording_url: None, low_latency: false, preference: None, audio_only: None };
    start(&core, &mut lock(&PLAYBACK), 924, source, StartAt::LiveEdge).unwrap();
    let last = || sent(924, STATE).pop().unwrap_or_default();
    let time = || last()["timePos"].as_f64();
    let failed = || !sent(924, NEEDS_NEW_SOURCE).is_empty() || !sent(924, ENDED).is_empty();
    // Until `seconds` more have been played.
    let play = |seconds: f64| {
        let from = time().unwrap();
        wait_for(seconds as u64 + 15, &|| failed() || time().is_some_and(|t| t >= from + seconds));
    };

    let t = Instant::now();
    wait_for(20, &|| failed() || (time().is_some() && last()["wallMs"].is_i64()));
    eprintln!("open: {:?}", t.elapsed());
    assert!(!failed());
    let (from, t) = (time().unwrap(), Instant::now());
    play(20.0);
    let before = last()["variant"].clone();
    set_quality(924, Some(480), None).unwrap();
    play(10.0);
    let state = last();
    let now_s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs_f64();
    let behind_s = now_s - state["wallMs"].as_i64().unwrap() as f64 / 1000.0;
    eprintln!("{:.1} s played in {:?}, {behind_s:.1} s behind, {state}", time().unwrap() - from, t.elapsed());
    assert!(!failed() && time().unwrap() >= from + 25.0);
    assert!(behind_s.abs() < 30.0);
    assert_ne!(state["variant"], before);
    let height = core.get("video-params/h");
    assert_eq!(height.as_deref(), Some("480"));

    stop_player(924).unwrap();
    lock(&PLAYERS).clear_window(0);
    core.shutdown();
}

#[test]
#[ignore = "needs a system libmpv, the network and a signed address in SIDEKICK_TEST_RECORDING"]
fn opens_a_real_recording() {
    let raw = std::env::var("SIDEKICK_TEST_RECORDING").expect("SIDEKICK_TEST_RECORDING");
    let url = file_source::allowed_file_url(&raw).expect("a recording");
    let variants = tauri::async_runtime::block_on(file_source::fetch_variants(&url)).expect("playlist");
    eprintln!("variants: {:?}", variants.iter().map(|v| &v.name).collect::<Vec<_>>());
    assert!(variants.len() > 1);
    let other = variants[1].height;

    record_events();
    let core = silent_core();
    lock(&PLAYERS).take(917, || Ok(core.clone())).unwrap();
    attach(&core, 917);
    // As a live stream before it leaves the core.
    for (name, value) in file_source::live_properties() {
        core.set(name, &value).unwrap();
    }
    let id = file_session(917, None);
    let file = FilePlayback { id, start_s: 3000.0, ..file_playback(&raw, None) };
    lock(&PLAYBACK).insert(917, Playback::File(file));
    let near = |at: f64| {
        sent(917, STATE).last().is_some_and(|s| {
            s["timePos"].as_f64().is_some_and(|t| t >= at - 10.0 && t < at + 20.0) && s["seeking"] == false
        })
    };
    let took = |what: &str, since: Instant| eprintln!("{what}: {:?}", since.elapsed());

    let t = Instant::now();
    file_found(917, id, Ok(variants));
    wait_for(15, &|| near(3000.0) && sent(917, STATE).last().unwrap()["duration"].as_f64().is_some_and(|d| d > 3000.0));
    took("open at 3000 s", t);

    let t = Instant::now();
    seek(917, 60.0).unwrap();
    wait_for(5, &|| near(60.0));
    took("seek to 60 s", t);

    // Another quality while paused: the same second, still paused.
    set(917, Some(true), None, None, None, None).unwrap();
    wait_for(5, &|| sent(917, STATE).last().unwrap()["paused"] == true);
    let at = core.get("time-pos").unwrap().parse::<f64>().unwrap();
    let t = Instant::now();
    set_quality(917, Some(other), None).unwrap();
    assert!(file_is_opening(917));
    wait_for(15, &|| !file_is_opening(917) && near(60.0));
    took("another quality", t);
    let last = sent(917, STATE).pop().unwrap();
    assert!((last["timePos"].as_f64().unwrap() - at).abs() < 0.5, "{at} -> {last}");
    assert_eq!((&last["paused"], &last["variant"]), (&true.into(), &1.into()));

    // Seeks while it opens: the last one counts.
    set_quality(917, None, None).unwrap();
    seek(917, 500.0).unwrap();
    seek(917, 1200.0).unwrap();
    wait_for(15, &|| !file_is_opening(917) && near(1200.0));
    assert_eq!(core.get("pause").as_deref(), Some("yes"));
    assert!(sent(917, FAILED).is_empty() && sent(917, ENDED).is_empty());

    stop_player(917).unwrap();
    lock(&PLAYERS).clear_window(0);
    core.shutdown();
}

#[test]
fn a_closed_players_settings_and_events_do_not_reach_the_next_one() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    record_events();
    let paused_states = |player| sent(player, STATE).iter().filter(|p| p["paused"] == true).count();
    let wait_for = |what: &dyn Fn() -> bool| wait_for(5, what);
    let core = silent_core();

    set_session(913, 13);
    attach(&core, 913);
    for (name, value) in [("volume", "30"), ("mute", "yes"), ("speed", "2"), ("pause", "yes"), ("af", "lavfi=[volume=-3dB]")] {
        core.set(name, value).unwrap();
    }
    core.set("keepaspect", "no").unwrap();
    core.set("panscan", "1").unwrap();
    wait_for(&|| paused_states(913) > 0);

    // 913 closes, 914 takes its core.
    lock(&LIVE).remove(&913);
    attach(&core, 914);
    prepare(&core, &Sound::default(), 1.0, Fit::Fit).unwrap();
    let get = |name| core.get(name).unwrap_or_default();
    assert_eq!(get("volume").parse::<f64>().unwrap(), 100.0);
    assert_eq!(get("speed").parse::<f64>().unwrap(), 1.0);
    assert_eq!((get("mute").as_str(), get("pause").as_str(), get("af").as_str()), ("no", "no", ""));
    assert_eq!(picture_size(&core), ("yes".to_string(), 0.0));

    set_session(914, 14);
    let before = paused_states(913);
    core.set("pause", "yes").unwrap();
    wait_for(&|| paused_states(914) > 0);
    assert_eq!(paused_states(913), before);
    lock(&LIVE).remove(&914);
}

#[test]
fn a_loop_starts_over_without_an_end() {
    if ffi::libmpv().is_none() {
        eprintln!("skipped: no system libmpv");
        return;
    }
    const ID: PlayerId = 919;
    record_events();
    let core = silent_core();
    attach(&core, ID);
    let path = wav("loop", 3);
    core.set("hr-seek", "yes").unwrap();
    repeat(&core, &LoopRange::Part { start_s: 1.0, end_s: 2.0 }).unwrap();
    core.load(path.to_str().unwrap(), file_session(ID, None)).unwrap();
    // What the page takes over: not while mpv seeks. Without a picture the time runs a little behind mpv's own.
    let times = |from: usize| -> Vec<f64> {
        let states = sent(ID, STATE).split_off(from);
        states.iter().filter(|s| s["seeking"] == false).filter_map(|s| s["timePos"].as_f64()).collect()
    };
    let lap = |from| times(from).windows(2).position(|w| w[1] < w[0] - 0.4);

    wait_for(10, &|| lap(0).is_some());
    let second_lap = times(0).split_off(lap(0).unwrap() + 1);
    assert!(second_lap.iter().all(|t| (0.6..2.1).contains(t)), "{second_lap:?}");
    let from = sent(ID, STATE).len();
    repeat(&core, &LoopRange::All).unwrap();
    wait_for(10, &|| lap(from).is_some());
    assert!(times(from).iter().any(|t| *t > 2.1), "{:?}", times(from));
    assert!(sent(ID, STATE).iter().all(|s| s["eofReached"] != true));
    assert!(sent(ID, ENDED).is_empty());

    repeat(&core, &LoopRange::None).unwrap();
    core.command(&["seek", "2.5", "absolute"]).unwrap();
    wait_for(10, &|| !sent(ID, ENDED).is_empty());

    lock(&LIVE).remove(&ID);
    core.shutdown();
    std::fs::remove_file(path).ok();
}

#[test]
#[ignore = "needs a system libmpv, the network and a clip's address in SIDEKICK_TEST_CLIP"]
fn opens_a_real_clip() {
    const ID: PlayerId = 918;
    let raw = std::env::var("SIDEKICK_TEST_CLIP").expect("SIDEKICK_TEST_CLIP");
    let url = file_source::allowed_file_url(&raw).expect("a clip");
    let variants =
        tauri::async_runtime::block_on(file_source::fetch_variants(&url)).expect("playlist");

    record_events();
    let core = silent_core();
    lock(&PLAYERS).take(ID, || Ok(core.clone())).unwrap();
    attach(&core, ID);
    let id = file_session(ID, None);
    let file = FilePlayback {
        id,
        start_s: 2.0,
        ..file_playback(&raw, None)
    };
    lock(&PLAYBACK).insert(ID, Playback::File(file));
    let last = || sent(ID, STATE).pop().unwrap_or_default();
    let time = || last()["timePos"].as_f64().unwrap_or(-1.0);

    let t = Instant::now();
    file_found(ID, id, Ok(variants));
    wait_for(10, &|| {
        time() >= 1.5 && last()["duration"].as_f64().is_some_and(|d| d > 2.0)
    });
    eprintln!(
        "open at 2 s: {:?}, {} s long",
        t.elapsed(),
        last()["duration"]
    );

    seek(ID, last()["duration"].as_f64().unwrap() - 1.0).unwrap();
    wait_for(10, &|| !sent(ID, ENDED).is_empty());
    // As the page's "replay" does.
    seek(ID, 0.0).unwrap();
    set(ID, Some(false), None, None, None, None).unwrap();
    wait_for(10, &|| {
        time() > 0.2 && time() < 5.0 && last()["paused"] == false
    });
    // A loop set while it plays.
    let ends = sent(ID, ENDED).len();
    set_loop(ID, LoopRange::Part { start_s: 1.0, end_s: 3.0 }).unwrap();
    wait_for(10, &|| time() > 2.5);
    wait_for(10, &|| (0.9..2.0).contains(&time()));
    assert_eq!(sent(ID, ENDED).len(), ends);
    assert!(set_loop(ID, LoopRange::Part { start_s: 3.0, end_s: 1.0 }).is_err());
    lock(&LOOPS).remove(&ID);
    assert!(sent(ID, FAILED).is_empty());

    stop_player(ID).unwrap();
    lock(&PLAYERS).clear_window(0);
    core.shutdown();
}
