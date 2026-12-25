//! Pure planning for the HLS loader: which segment to fetch next, from playlist snapshots.
//!
//! Segments are followed by `seq` across playlist refreshes; a live position that fell out of the
//! window rejoins the live edge; a recording that ran out hands over to the live playlist.

use super::playlist::{MediaPlaylist, Segment};

/// PDTs of the same frame in different playlists may differ by rounding.
const PDT_TOLERANCE_MS: i64 = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartAt {
    /// A few seconds behind the live edge (4.5 s low latency, else 9 s).
    LiveEdge,
    /// The frame captured at this wall-clock time (ms): DVR.
    Wall(i64),
}

/// Index of the segment to start at. `LiveEdge`: `offset_s` of playlist (prefetch included)
/// before its end. `Wall`: the segment whose `[pdt, pdt + duration)` holds the time, clamped to
/// the dated range (like `positionForWall` in dvrPlaylist.ts); `None` without dates or segments.
pub fn start_index(p: &MediaPlaylist, start: StartAt, offset_s: f64) -> Option<usize> {
    if p.segments.is_empty() {
        return None;
    }
    match start {
        StartAt::LiveEdge => {
            let mut behind = 0.0;
            for (i, s) in p.segments.iter().enumerate().rev() {
                behind += s.duration;
                if behind >= offset_s {
                    return Some(i);
                }
            }
            Some(0)
        }
        StartAt::Wall(ms) => {
            let mut found = None;
            for (i, s) in p.segments.iter().enumerate() {
                let Some(pdt) = s.pdt_ms else { continue };
                if pdt > ms {
                    return Some(found.unwrap_or(i));
                }
                found = Some(i);
            }
            found
        }
    }
}

fn end_ms(s: &Segment) -> Option<i64> {
    s.pdt_ms.map(|t| t + (s.duration * 1000.0).round() as i64)
}

/// Wall clock at the playlist's end, prefetch included.
pub(super) fn live_edge_ms(p: &MediaPlaylist) -> Option<i64> {
    p.segments.last().and_then(end_ms)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    Live,
    Recording,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Fetch(Segment),
    /// Nothing new yet: refresh the playlist when due.
    Wait,
    End,
}

/// Decides the next segment from playlist snapshots; no I/O. Segments are followed by `seq`.
#[derive(Debug)]
pub struct Planner {
    source: Source,
    start: StartAt,
    offset_s: f64,
    next_seq: Option<u64>,
    /// The last fetched segment: seq, PDT, end PDT.
    last: Option<(u64, Option<i64>, Option<i64>)>,
}

impl Planner {
    pub fn new(source: Source, start: StartAt, offset_s: f64) -> Self {
        Self {
            source,
            start,
            offset_s,
            next_seq: None,
            last: None,
        }
    }

    pub fn source(&self) -> Source {
        self.source
    }

    /// The next step for playlist `p` (of the current source). `live` is the live playlist while
    /// the source is the recording: once the recording runs out, playback moves to live.
    pub fn next(&mut self, p: &MediaPlaylist, live: Option<&MediaPlaylist>) -> Step {
        let Some(next) = self.next_seq else {
            // A wall-clock start on an undated playlist starts behind the live edge instead.
            let index = start_index(p, self.start, self.offset_s)
                .or_else(|| start_index(p, StartAt::LiveEdge, self.offset_s));
            return match index {
                Some(i) => Step::Fetch(p.segments[i].clone()),
                None if p.ended => Step::End,
                None => Step::Wait,
            };
        };
        let first = p.segments.first().map(|s| s.seq);
        if self.source == Source::Live && first.is_some_and(|f| next < f) {
            // Too slow: the next segment left the window. Rejoin behind the edge.
            log::debug!("hls: segment {next} fell off the live playlist; rejoining the live edge");
            self.next_seq = None;
            self.start = StartAt::LiveEdge;
            return self.next(p, live);
        }
        // `>=` also steps over a hole in the numbering.
        if let Some(s) = p.segments.iter().find(|s| s.seq >= next) {
            return Step::Fetch(s.clone());
        }
        match self.source {
            Source::Live if p.ended => Step::End,
            Source::Live => Step::Wait,
            Source::Recording if !p.ended => Step::Wait,
            Source::Recording => self.recording_ran_out(live),
        }
    }

    /// Kick republishes the ongoing broadcast's recording with `#EXT-X-ENDLIST` every time (see
    /// `stripEndList` in dvrPlaylist.ts), so its end says little: continue on the live playlist at
    /// the frame after the recording's last one. A recording lagging behind the live window skips
    /// ahead to the window's start (`start_index` clamps). Ends only when live has ended too and
    /// holds nothing newer than the recording.
    fn recording_ran_out(&mut self, live: Option<&MediaPlaylist>) -> Step {
        let end = self.last.and_then(|(_, _, end)| end);
        let Some(live) = live else {
            return Step::End;
        };
        let newer = match end {
            Some(end) => live_edge_ms(live).is_some_and(|edge| edge > end + PDT_TOLERANCE_MS),
            None => !live.segments.is_empty(),
        };
        if live.ended && !newer {
            return Step::End;
        }
        log::debug!("hls: recording ran out; continuing on the live playlist");
        self.source = Source::Live;
        self.start = end.map_or(StartAt::LiveEdge, StartAt::Wall);
        self.next_seq = None;
        self.next(live, None)
    }

    /// Records `seg` as fetched (fully or cut short): the next one follows it.
    pub fn done(&mut self, seg: &Segment) {
        self.next_seq = Some(seg.seq + 1);
        self.last = Some((seg.seq, seg.pdt_ms, end_ms(seg)));
    }

    /// Carries the position over to another variant's playlist `p`: by `seq` when both number
    /// segments alike (IVS does: the last fetched seq has the same PDT there), else by PDT.
    pub fn remap(&mut self, p: &MediaPlaylist) {
        let Some((seq, pdt, end)) = self.last else {
            return;
        };
        let same =
            p.segments
                .iter()
                .find(|s| s.seq == seq)
                .is_some_and(|s| match (s.pdt_ms, pdt) {
                    (Some(a), Some(b)) => (a - b).abs() <= PDT_TOLERANCE_MS,
                    _ => true,
                });
        if same {
            return;
        }
        let Some(end) = end else {
            return; // no dates to map by: keep the seq
        };
        self.next_seq = match p
            .segments
            .iter()
            .find(|s| s.pdt_ms.is_some_and(|t| t >= end - PDT_TOLERANCE_MS))
        {
            Some(s) => Some(s.seq),
            // Everything there is older: wait for what comes after it.
            None => p.segments.last().map(|s| s.seq + 1).or(self.next_seq),
        };
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::playlist::parse_media;
    use super::*;
    use reqwest::Url;

    pub(crate) const MEDIA: &str = include_str!("fixtures/kick_media_prefetch.m3u8");
    pub(crate) const RECORDING: &str = include_str!("fixtures/kick_recording.m3u8");
    pub(crate) const FIRST_PDT_MS: i64 = 1_791_201_063_963;
    pub(crate) const REC_FIRST_PDT_MS: i64 = 1_791_302_607_660;

    pub(crate) fn base() -> Url {
        Url::parse("https://example.playback.live-video.net/a/media/hls/x.m3u8").unwrap()
    }

    pub(crate) fn live() -> MediaPlaylist {
        parse_media(MEDIA, &base()).unwrap()
    }

    pub(crate) fn recording() -> MediaPlaylist {
        parse_media(RECORDING, &base()).unwrap()
    }

    /// The live fixture shifted by `by` segments (new segments appended, old ones dropped).
    pub(crate) fn advanced(by: u64) -> MediaPlaylist {
        let mut p = live();
        for s in &mut p.segments {
            s.seq += by;
            s.pdt_ms = s.pdt_ms.map(|t| t + by as i64 * 2000);
        }
        p
    }

    pub(crate) fn fetched_seqs(
        planner: &mut Planner,
        p: &MediaPlaylist,
        live: Option<&MediaPlaylist>,
    ) -> (Vec<u64>, Step) {
        let mut seqs = Vec::new();
        loop {
            match planner.next(p, live) {
                Step::Fetch(s) => {
                    seqs.push(s.seq);
                    planner.done(&s);
                }
                other => return (seqs, other),
            }
        }
    }

    #[test]
    fn start_index_lands_offset_behind_live_edge() {
        let p = live();
        // 4.5 s on 2 s segments: 3rd from last, prefetch segments included.
        assert_eq!(start_index(&p, StartAt::LiveEdge, 4.5), Some(3));
        assert_eq!(start_index(&p, StartAt::LiveEdge, 9.0), Some(1));
        assert_eq!(start_index(&p, StartAt::LiveEdge, 60.0), Some(0));
        let empty = MediaPlaylist {
            target_duration: 2.0,
            segments: vec![],
            ended: false,
            ad: false,
        };
        assert_eq!(start_index(&empty, StartAt::LiveEdge, 4.5), None);
    }

    #[test]
    fn start_index_finds_wall_clock_segment() {
        let p = live();
        let at = |ms| start_index(&p, StartAt::Wall(ms), 4.5);
        assert_eq!(at(FIRST_PDT_MS + 5000), Some(2));
        assert_eq!(at(FIRST_PDT_MS + 4000), Some(2));
        assert_eq!(at(FIRST_PDT_MS + 3999), Some(1));
        // Clamped to the playlist's range.
        assert_eq!(at(FIRST_PDT_MS - 60_000), Some(0));
        assert_eq!(at(FIRST_PDT_MS + 60_000), Some(5));
        let r = recording();
        assert_eq!(
            start_index(&r, StartAt::Wall(REC_FIRST_PDT_MS + 25_001), 0.0),
            Some(2)
        );
    }

    #[test]
    fn follows_seq_across_refreshes_and_rejoins_live_edge_when_fallen_off() {
        let mut planner = Planner::new(Source::Live, StartAt::LiveEdge, 4.5);
        let (seqs, step) = fetched_seqs(&mut planner, &live(), None);
        assert_eq!(seqs, [6840, 6841, 6842]);
        assert_eq!(step, Step::Wait);
        let (seqs, _) = fetched_seqs(&mut planner, &advanced(2), None);
        assert_eq!(seqs, [6843, 6844]);
        // Too slow: 6845 is gone; start again 4.5 s behind the edge.
        let (seqs, _) = fetched_seqs(&mut planner, &advanced(20), None);
        assert_eq!(seqs, [6860, 6861, 6862]);
    }

    #[test]
    fn recording_hands_over_to_live_when_the_live_window_covers_its_end() {
        let rec = recording();
        // A live window starting where the recording's last segment ends.
        let rec_end = REC_FIRST_PDT_MS + 35_000;
        let mut live = live();
        let shift = rec_end - 1000 - FIRST_PDT_MS;
        for s in &mut live.segments {
            s.pdt_ms = s.pdt_ms.map(|t| t + shift);
        }
        let mut planner = Planner::new(Source::Recording, StartAt::Wall(REC_FIRST_PDT_MS), 4.5);
        // live[0] covers [end - 1 s, end + 1 s): continue there...
        let (seqs, _) = fetched_seqs(&mut planner, &rec, Some(&live));
        assert_eq!(seqs, [0, 1, 2, 6837]);
        assert_eq!(planner.source(), Source::Live);
        // ...then follow the live playlist.
        let (seqs, step) = fetched_seqs(&mut planner, &live, None);
        assert_eq!(seqs, [6838, 6839, 6840, 6841, 6842]);
        assert_eq!(step, Step::Wait);
    }

    #[test]
    fn recording_lagging_the_live_window_hands_over_to_its_start() {
        let rec = recording();
        // The live window starts 20 s after the recording's last frame: skip ahead to it.
        let rec_end = REC_FIRST_PDT_MS + 35_000;
        let mut live = live();
        let shift = rec_end + 20_000 - FIRST_PDT_MS;
        for s in &mut live.segments {
            s.pdt_ms = s.pdt_ms.map(|t| t + shift);
        }
        let mut planner = Planner::new(Source::Recording, StartAt::Wall(REC_FIRST_PDT_MS), 4.5);
        let (seqs, _) = fetched_seqs(&mut planner, &rec, Some(&live));
        assert_eq!(seqs, [0, 1, 2, 6837]);
        assert_eq!(planner.source(), Source::Live);
        let (seqs, step) = fetched_seqs(&mut planner, &live, None);
        assert_eq!(seqs, [6838, 6839, 6840, 6841, 6842]);
        assert_eq!(step, Step::Wait);
    }

    #[test]
    fn wall_start_without_dates_starts_behind_the_live_edge() {
        let mut p = live();
        for s in &mut p.segments {
            s.pdt_ms = None;
        }
        let mut planner = Planner::new(Source::Live, StartAt::Wall(FIRST_PDT_MS), 4.5);
        assert!(matches!(planner.next(&p, None), Step::Fetch(ref s) if s.seq == 6840));
    }

    #[test]
    fn variant_switch_maps_by_seq_or_by_pdt() {
        let mut planner = Planner::new(Source::Live, StartAt::LiveEdge, 4.5);
        let p = live();
        let Step::Fetch(s) = planner.next(&p, None) else {
            panic!()
        };
        planner.done(&s); // 6840
                          // Same numbering (IVS): keep going by seq.
        planner.remap(&p);
        assert!(matches!(planner.next(&p, None), Step::Fetch(ref s) if s.seq == 6841));
        // Different numbering, same clock: continue at the same wall time.
        let mut other = live();
        for s in &mut other.segments {
            s.seq += 1000;
        }
        planner.remap(&other);
        assert!(matches!(planner.next(&other, None), Step::Fetch(ref s) if s.seq == 7841));
    }
}
