//! Maps stream time stamps (as reported by mpv's `time-pos` with `rebase-start-time=no`) to wall-clock time.

/// 33-bit PTS at 90 kHz wraps after this many seconds.
const PTS_WRAP_S: f64 = 8_589_934_592.0 / 90_000.0;

#[derive(Debug, Clone, PartialEq)]
pub struct SegmentInfo {
    pub seq: u64,
    pub pdt_ms: i64,
    pub duration_s: f64,
    /// Raw first PTS of the segment (as returned by [`first_pts_s`]); unwrapped by [`Timeline::push`].
    pub first_pts_s: f64,
    pub variant: usize,
    /// MPEG-TS, whose 33-bit time stamps start over; fMP4's don't.
    pub wraps: bool,
}

/// Maps stream PTS to wall-clock milliseconds using each segment's own PDT and first PTS.
///
/// `wall_ms_at` takes mpv's `time-pos` (run with `rebase-start-time=no`). mpv keeps demuxed
/// timestamps continuous across 33-bit wraps, so the input is treated as *unwrapped* seconds and
/// compared against segment starts that `push` unwraps against the previous segment.
/// Variant switches need no special handling: every segment carries its own PDT/PTS pair.
#[derive(Debug, Default)]
pub struct Timeline {
    /// Sorted by unwrapped `first_pts_s`.
    segments: Vec<SegmentInfo>,
}

impl Timeline {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, mut s: SegmentInfo) {
        if let Some(prev) = self.segments.last().filter(|_| s.wraps) {
            let k = ((prev.first_pts_s - s.first_pts_s) / PTS_WRAP_S).round();
            s.first_pts_s += k * PTS_WRAP_S;
        }
        // Replace a re-pushed segment, then keep ordering by unwrapped PTS.
        self.segments.retain(|x| x.seq != s.seq);
        let at = self
            .segments
            .partition_point(|x| x.first_pts_s <= s.first_pts_s);
        self.segments.insert(at, s);
    }

    /// Wall-clock ms for `pts_s` (continuous seconds), or `None` before the first known segment
    /// or past the end of the last one.
    pub fn wall_ms_at(&self, pts_s: f64) -> Option<i64> {
        let at = self.segments.partition_point(|x| x.first_pts_s <= pts_s);
        let s = self.segments.get(at.checked_sub(1)?)?;
        let is_last = at == self.segments.len();
        if is_last && pts_s >= s.first_pts_s + s.duration_s {
            return None;
        }
        Some(s.pdt_ms + ((pts_s - s.first_pts_s) * 1000.0).round() as i64)
    }

    /// Drops segments that start before `pts_s` and end before it too (keeps the one containing it).
    pub fn prune_before(&mut self, pts_s: f64) {
        self.segments
            .retain(|s| s.first_pts_s + s.duration_s > pts_s);
    }
}

/// PTS (seconds) of the first PES packet carrying one, in byte order, from a buffer of 188-byte
/// TS packets starting on a packet boundary. `None` if the bytes hold no PTS yet (retry with more).
pub fn first_pts_s(ts: &[u8]) -> Option<f64> {
    for p in ts.chunks_exact(188) {
        if p[0] != 0x47 {
            return None;
        }
        if p[1] & 0x40 == 0 {
            continue; // not a payload_unit_start
        }
        let mut off = 4;
        match (p[3] >> 4) & 3 {
            1 => {}
            3 => off += 1 + p[4] as usize,
            _ => continue,
        }
        if off + 14 > 188 || p[off..off + 3] != [0, 0, 1] {
            continue;
        }
        if p[off + 6] & 0xC0 != 0x80 || p[off + 7] & 0x80 == 0 {
            continue; // no optional PES header / no PTS
        }
        let b = &p[off + 9..off + 14];
        let ticks = (((b[0] >> 1) & 7) as u64) << 30
            | (b[1] as u64) << 22
            | ((b[2] >> 1) as u64) << 15
            | (b[3] as u64) << 7
            | (b[4] >> 1) as u64;
        return Some(ticks as f64 / 90_000.0);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(seq: u64, pdt_ms: i64, first_pts_s: f64, variant: usize) -> SegmentInfo {
        SegmentInfo {
            seq,
            pdt_ms,
            duration_s: 2.0,
            first_pts_s,
            variant,
            wraps: true,
        }
    }

    /// fMP4 counts on in 64 bits: a stream that starts over has a smaller time, not a wrapped one.
    #[test]
    fn only_ts_times_are_unwrapped() {
        let mut ts = Timeline::new();
        ts.push(seg(1, 1_000_000, 95_442.0, 0));
        ts.push(seg(2, 1_002_000, 0.2824, 0));
        assert_eq!(ts.wall_ms_at(1.0), None);
        let mut fmp4 = Timeline::new();
        fmp4.push(SegmentInfo { wraps: false, ..seg(1, 1_000_000, 95_442.0, 0) });
        fmp4.push(SegmentInfo { wraps: false, ..seg(2, 1_002_000, 0.2824, 0) });
        assert_eq!(fmp4.wall_ms_at(1.2824), Some(1_003_000));
    }

    // Fixture generated with:
    //   ffmpeg -f lavfi -i testsrc=size=320x180:rate=30 -f lavfi -i sine -t 1 \
    //     -c:v libx264 -c:a aac -output_ts_offset 1234.5 -f mpegts out.ts; head -c 4136 out.ts
    // `ffprobe -show_packets` reports the first video packet at pts_time 1235.9, and the first
    // PES in byte order is that video PES.
    #[test]
    fn reads_first_pts_from_ts_fixture() {
        let ts = include_bytes!("fixtures/first_packets.ts");
        let pts = first_pts_s(ts).expect("pts");
        assert!((pts - 1235.9).abs() < 1e-4, "{pts}");
        assert_eq!(first_pts_s(&ts[..188 * 3]), None);
        assert_eq!(first_pts_s(&[]), None);
        assert_eq!(first_pts_s(&[0u8; 400]), None);
    }

    #[test]
    fn maps_wall_clock_within_a_segment() {
        let mut t = Timeline::new();
        t.push(seg(1, 1_000_000, 100.0, 0));
        assert_eq!(t.wall_ms_at(100.0), Some(1_000_000));
        assert_eq!(t.wall_ms_at(101.2504), Some(1_001_250));
        t.push(seg(2, 1_002_000, 102.0, 0));
        assert_eq!(t.wall_ms_at(102.5), Some(1_002_500));
    }

    #[test]
    fn maps_wall_clock_across_pts_wrap_and_variant_switch() {
        let mut t = Timeline::new();
        t.push(seg(1, 1_000_000, 95442.0, 0));
        // 95442 + 2 = 95444 > wrap (95443.7176): raw PTS restarts at ~0.28.
        t.push(seg(2, 1_002_000, 0.2824, 1));
        t.push(seg(3, 1_004_000, 2.2824, 0));
        // mpv time-pos is continuous (unwrapped).
        let a = t.wall_ms_at(95443.0).unwrap();
        let b = t.wall_ms_at(95443.7176 + 0.5).unwrap();
        let c = t.wall_ms_at(95443.7176 + 2.5).unwrap();
        assert_eq!(a, 1_001_000);
        assert!(a < b && b < c);
        assert!((b - 1_002_218).abs() <= 2, "{b}");
        assert!((c - 1_004_218).abs() <= 2, "{c}");
    }

    #[test]
    fn returns_none_outside_known_segments() {
        let mut t = Timeline::new();
        assert_eq!(t.wall_ms_at(5.0), None);
        t.push(seg(1, 1_000_000, 100.0, 0));
        assert_eq!(t.wall_ms_at(99.9), None);
        assert_eq!(t.wall_ms_at(102.1), None);
        t.push(seg(2, 1_002_000, 102.0, 0));
        assert!(t.wall_ms_at(102.1).is_some());
        t.prune_before(102.0);
        assert_eq!(t.wall_ms_at(101.0), None);
        assert!(t.wall_ms_at(102.1).is_some());
    }
}
