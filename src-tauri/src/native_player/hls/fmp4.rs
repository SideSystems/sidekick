//! What the loader needs to know of fragmented MP4 (Twitch sends some channels in it): the tracks' time scales and when a
//! fragment starts. The bytes come from the network: every size is checked, and nothing here can panic or loop.

/// The box at the start of `bytes`: its type, its content, and what follows it. `None` while `bytes` do not hold all of it,
/// or when its size makes no sense (0, "to the end of the file", is no size in a stream).
fn split_box(bytes: &[u8]) -> Option<([u8; 4], &[u8], &[u8])> {
    let (kind, start, size) = header(bytes)?;
    let content = bytes.get(start..size)?;
    Some((kind, content, &bytes[size..]))
}

/// The type, header length and whole size of the box at the start of `bytes`.
fn header(bytes: &[u8]) -> Option<([u8; 4], usize, usize)> {
    let short = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?);
    let kind = bytes.get(4..8)?.try_into().ok()?;
    let (start, size) = match short {
        1 => (16, usize::try_from(u64::from_be_bytes(bytes.get(8..16)?.try_into().ok()?)).ok()?),
        _ => (8, usize::try_from(short).ok()?),
    };
    (size >= start).then_some((kind, start, size))
}

/// The contents of the boxes `kind` directly in `bytes`.
fn children<'a>(mut bytes: &'a [u8], kind: &'a [u8; 4]) -> impl Iterator<Item = &'a [u8]> {
    std::iter::from_fn(move || {
        let (found, content, rest) = split_box(bytes)?;
        bytes = rest;
        Some((found == *kind).then_some(content))
    })
    .flatten()
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))
}

/// Where a full box's fields after its two dates start: they are 64 bits wide in version 1.
fn after_dates(full_box: &[u8]) -> Option<usize> {
    Some(if *full_box.first()? == 1 { 20 } else { 12 })
}

/// The ID and the time scale (`mdhd`) of each track in an init segment.
pub fn timescales(init: &[u8]) -> Vec<(u32, u32)> {
    let track = |trak: &[u8]| {
        let tkhd = children(trak, b"tkhd").next()?;
        let mdhd = children(children(trak, b"mdia").next()?, b"mdhd").next()?;
        Some((u32_at(tkhd, after_dates(tkhd)?)?, u32_at(mdhd, after_dates(mdhd)?).filter(|&scale| scale > 0)?))
    };
    children(init, b"moov").flat_map(|moov| children(moov, b"trak")).filter_map(track).collect()
}

/// When a fragment starts, in seconds: the earliest `tfdt` of its first `moof`. `None` while the bytes do not hold all of it.
pub fn first_time_s(mut fragment: &[u8], scales: &[(u32, u32)]) -> Option<f64> {
    let moof = loop {
        let (kind, content, rest) = split_box(fragment)?;
        if kind == *b"moof" {
            break content;
        }
        fragment = rest;
    };
    let time = |traf: &[u8]| {
        let track = u32_at(children(traf, b"tfhd").next()?, 4)?;
        let (_, scale) = scales.iter().find(|(id, _)| *id == track)?;
        let tfdt = children(traf, b"tfdt").next()?;
        let ticks = match tfdt.first()? {
            1 => u64::from_be_bytes(tfdt.get(4..12)?.try_into().ok()?),
            _ => u64::from(u32_at(tfdt, 4)?),
        };
        Some(ticks as f64 / f64::from(*scale))
    };
    children(moof, b"traf").filter_map(time).reduce(f64::min)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Of a real stream (2026-12-24): the init segment, and the first KiB of a fragment, its `emsg` and media blanked.
    const INIT: &[u8] = include_bytes!("fixtures/twitch-init.mp4");
    const FRAGMENT: &[u8] = include_bytes!("fixtures/twitch-fragment.m4s");

    #[test]
    fn finds_the_time_scales_of_sound_and_picture() {
        assert_eq!(timescales(INIT), [(1, 48_000), (2, 1_000_000)]);
        assert!(timescales(&INIT[..200]).is_empty());
        assert!(timescales(FRAGMENT).is_empty());
    }

    /// `ffprobe -show_packets` on both files joined: the picture starts (`dts_time`) at 13416.033, the sound at 13416.043667.
    #[test]
    fn a_fragment_starts_at_its_earliest_packet() {
        let time = first_time_s(FRAGMENT, &timescales(INIT)).expect("time");
        assert!((time - 13_416.033).abs() < 0.001, "{time}");
        let sound = first_time_s(FRAGMENT, &[(1, 48_000)]).expect("time");
        assert!((sound - 13_416.043_667).abs() < 0.001, "{sound}");
        assert_eq!(first_time_s(FRAGMENT, &[(9, 1000)]), None, "an unknown track");
    }

    #[test]
    fn incomplete_bytes_have_no_time_yet() {
        let scales = timescales(INIT);
        assert_eq!(first_time_s(&FRAGMENT[..100], &scales), None);
        for len in 0..FRAGMENT.len() {
            let time = first_time_s(&FRAGMENT[..len], &scales);
            assert_eq!(time.is_some(), len >= 744, "{len}");
        }
    }

    #[test]
    fn nonsense_is_no_time_and_no_panic() {
        let scales = [(1, 48_000)];
        let noise: Vec<u8> = (0..4096u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
        for at in 0..noise.len() {
            assert_eq!(first_time_s(&noise[at..], &scales), None);
            assert!(timescales(&noise[at..]).is_empty());
        }
        let sized = |size: u32, kind: &[u8; 4]| [&size.to_be_bytes()[..], kind, &[0; 16]].concat();
        for size in [0, 1, 7, 25, u32::MAX] {
            assert_eq!(first_time_s(&sized(size, b"free"), &scales), None, "{size}");
            assert_eq!(first_time_s(&sized(size, b"moof"), &scales), None, "{size}");
        }
        // Damaged inside a box that is whole.
        for at in 0..FRAGMENT.len() {
            let mut damaged = FRAGMENT.to_vec();
            damaged[at] = 0xFF;
            let _ = first_time_s(&damaged, &timescales(INIT));
        }
    }
}
