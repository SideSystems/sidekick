//! MPEG-TS (H.264 + AAC, as Kick clips are) to MP4 or M4A without re-encoding: the TS is demuxed into samples and written into a plain,
//! non-fragmented MP4 (`ftyp`, `moov`, `mdat`).
//!
//! shortcut: the 33-bit TS timestamps are assumed not to wrap inside the clip (they wrap every 26 hours of stream time) and a clip with
//! several audio or video streams uses the first of each; upgrade when a real clip breaks either.

const TS_PACKET: usize = 188;
/// 90 kHz: the TS clock, used as the movie timescale and the video timescale.
const CLOCK: u64 = 90_000;
const AAC_FRAME_SAMPLES: u64 = 1024;
const AAC_RATES: [u32; 13] = [96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000, 7_350];

type Res<T> = Result<T, String>;

// ---------------------------------------------------------------------------
// Demux
// ---------------------------------------------------------------------------

struct Pes {
    pts: Option<u64>,
    dts: Option<u64>,
    data: Vec<u8>,
}

fn timestamp(b: &[u8]) -> u64 {
    (u64::from(b[0] >> 1) & 7) << 30 | u64::from(b[1]) << 22 | u64::from(b[2] >> 1) << 15 | u64::from(b[3]) << 7 | u64::from(b[4] >> 1)
}

fn parse_pes(raw: &[u8]) -> Option<Pes> {
    if raw.len() < 9 || raw[..3] != [0, 0, 1] {
        return None;
    }
    let header = usize::from(raw[8]);
    let flags = raw[7] >> 6;
    let data = raw.get(9 + header..)?.to_vec();
    let pts = (flags >= 2 && raw.len() >= 14).then(|| timestamp(&raw[9..14]));
    let dts = (flags == 3 && raw.len() >= 19).then(|| timestamp(&raw[14..19]));
    Some(Pes { pts, dts: dts.or(pts), data })
}

/// The video and audio elementary streams of a transport stream, one `Pes` per access unit / audio chunk.
fn demux(ts: &[u8]) -> Res<(Vec<Pes>, Vec<Pes>)> {
    let (mut pmt_pid, mut video_pid, mut audio_pid) = (None, None, None);
    let mut video_raw: Vec<u8> = Vec::new();
    let mut audio_raw: Vec<u8> = Vec::new();
    let (mut video, mut audio) = (Vec::new(), Vec::new());

    for packet in ts.chunks_exact(TS_PACKET) {
        if packet[0] != 0x47 {
            return Err("not a transport stream".into());
        }
        let start = packet[1] & 0x40 != 0;
        let pid = u16::from(packet[1] & 0x1f) << 8 | u16::from(packet[2]);
        let adaptation = (packet[3] >> 4) & 3;
        if adaptation & 1 == 0 {
            continue;
        }
        let offset = if adaptation & 2 != 0 { 5 + usize::from(packet[4]) } else { 4 };
        let Some(payload) = packet.get(offset..) else { continue };

        if pid == 0 && start {
            // PAT: the first real program's PMT.
            let section = payload.get(1 + usize::from(payload.first().copied().unwrap_or(0))..).unwrap_or_default();
            if section.len() > 12 && section[0] == 0 {
                let end = (3 + (usize::from(section[1] & 0xf) << 8 | usize::from(section[2]))).min(section.len()).saturating_sub(4);
                for entry in section.get(8..end).unwrap_or_default().chunks_exact(4) {
                    if entry[0] != 0 || entry[1] != 0 {
                        pmt_pid = Some(u16::from(entry[2] & 0x1f) << 8 | u16::from(entry[3]));
                        break;
                    }
                }
            }
        } else if Some(pid) == pmt_pid && start {
            let section = payload.get(1 + usize::from(payload.first().copied().unwrap_or(0))..).unwrap_or_default();
            if section.len() > 12 && section[0] == 2 {
                let end = (3 + (usize::from(section[1] & 0xf) << 8 | usize::from(section[2]))).min(section.len()).saturating_sub(4);
                let mut i = 12 + (usize::from(section[10] & 0xf) << 8 | usize::from(section[11]));
                while i + 5 <= end {
                    let es_pid = u16::from(section[i + 1] & 0x1f) << 8 | u16::from(section[i + 2]);
                    match section[i] {
                        0x1b if video_pid.is_none() => video_pid = Some(es_pid),
                        0x0f if audio_pid.is_none() => audio_pid = Some(es_pid),
                        _ => {}
                    }
                    i += 5 + (usize::from(section[i + 3] & 0xf) << 8 | usize::from(section[i + 4]));
                }
            }
        } else {
            let (raw, out) = if Some(pid) == video_pid {
                (&mut video_raw, &mut video)
            } else if Some(pid) == audio_pid {
                (&mut audio_raw, &mut audio)
            } else {
                continue;
            };
            if start {
                out.extend(parse_pes(raw));
                raw.clear();
            }
            raw.extend_from_slice(payload);
        }
    }
    video.extend(parse_pes(&video_raw));
    audio.extend(parse_pes(&audio_raw));
    Ok((video, audio))
}

// ---------------------------------------------------------------------------
// H.264
// ---------------------------------------------------------------------------

/// The byte ranges of the NAL units of an Annex B stream (without start codes and trailing zeros).
fn nal_ranges(data: &[u8]) -> Vec<(usize, usize)> {
    let mut starts = Vec::new();
    let mut i = 0;
    while i + 3 <= data.len() {
        if data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1 {
            starts.push(i + 3);
            i += 3;
        } else {
            i += 1;
        }
    }
    let mut ranges = Vec::new();
    for (n, &begin) in starts.iter().enumerate() {
        let mut end = starts.get(n + 1).map_or(data.len(), |next| next - 3);
        while end > begin && data[end - 1] == 0 {
            end -= 1;
        }
        if end > begin {
            ranges.push((begin, end));
        }
    }
    ranges
}

struct Bits<'a> {
    data: &'a [u8],
    pos: usize,
}

impl Bits<'_> {
    fn bit(&mut self) -> u32 {
        let byte = self.data.get(self.pos / 8).copied().unwrap_or(0);
        let bit = (byte >> (7 - self.pos % 8)) & 1;
        self.pos += 1;
        u32::from(bit)
    }
    fn bits(&mut self, n: u32) -> u32 {
        (0..n).fold(0, |value, _| value << 1 | self.bit())
    }
    fn ue(&mut self) -> u32 {
        let mut zeros = 0;
        while self.bit() == 0 && zeros < 32 {
            zeros += 1;
        }
        (1u64 << zeros).wrapping_sub(1) as u32 + self.bits(zeros)
    }
    fn se(&mut self) -> i32 {
        let value = self.ue();
        if value & 1 == 1 { (value / 2 + 1) as i32 } else { -((value / 2) as i32) }
    }
}

/// Picture size in pixels from a sequence parameter set (NAL header byte included).
fn sps_size(sps: &[u8]) -> (u32, u32) {
    let mut rbsp = Vec::with_capacity(sps.len());
    for (i, &b) in sps.iter().enumerate() {
        // Drop the emulation prevention byte of 00 00 03.
        if !(b == 3 && i >= 2 && sps[i - 1] == 0 && sps[i - 2] == 0) {
            rbsp.push(b);
        }
    }
    let mut r = Bits { data: &rbsp, pos: 8 };
    let profile = r.bits(8);
    r.bits(16);
    r.ue();
    let mut chroma = 1;
    if [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].contains(&profile) {
        chroma = r.ue();
        if chroma == 3 {
            r.bit();
        }
        r.ue();
        r.ue();
        r.bit();
        if r.bit() == 1 {
            for list in 0..if chroma == 3 { 12 } else { 8 } {
                if r.bit() == 1 {
                    let (mut last, mut next) = (8i32, 8i32);
                    for _ in 0..if list < 6 { 16 } else { 64 } {
                        if next != 0 {
                            next = (last + r.se() + 256) % 256;
                        }
                        if next != 0 {
                            last = next;
                        }
                    }
                }
            }
        }
    }
    r.ue();
    match r.ue() {
        0 => {
            r.ue();
        }
        1 => {
            r.bit();
            r.se();
            r.se();
            for _ in 0..r.ue() {
                r.se();
            }
        }
        _ => {}
    }
    r.ue();
    r.bit();
    let width_mbs = r.ue() + 1;
    let height_units = r.ue() + 1;
    let frame_mbs_only = r.bit();
    if frame_mbs_only == 0 {
        r.bit();
    }
    r.bit();
    let (mut left, mut right, mut top, mut bottom) = (0, 0, 0, 0);
    if r.bit() == 1 {
        (left, right, top, bottom) = (r.ue(), r.ue(), r.ue(), r.ue());
    }
    let crop_x = if chroma == 1 || chroma == 2 { 2 } else { 1 };
    let crop_y = (if chroma == 1 { 2 } else { 1 }) * (2 - frame_mbs_only);
    (width_mbs * 16 - crop_x * (left + right), (2 - frame_mbs_only) * height_units * 16 - crop_y * (top + bottom))
}

struct Sample {
    data: Vec<u8>,
    dts: u64,
    /// Composition offset: presentation time minus decode time.
    cts_offset: u32,
    sync: bool,
}

struct Video {
    samples: Vec<Sample>,
    sps: Vec<u8>,
    pps: Vec<u8>,
}

/// The access units of the video. A frame can be split over several PES packets, so the packets are joined first and the frames are
/// cut at their access unit delimiters (NAL type 9); a frame takes the timestamps of the PES packet it starts in.
fn video_samples(units: &[Pes]) -> Res<Video> {
    let mut stream = Vec::new();
    let mut stamps: Vec<(usize, u64, u64)> = Vec::new();
    for unit in units {
        if let (Some(pts), Some(dts)) = (unit.pts, unit.dts) {
            stamps.push((stream.len(), pts, dts));
        }
        stream.extend_from_slice(&unit.data);
    }

    let (mut sps, mut pps) = (Vec::new(), Vec::new());
    let mut samples: Vec<Sample> = Vec::new();
    let mut current: Option<(Sample, bool)> = None;
    let finish = |current: &mut Option<(Sample, bool)>, samples: &mut Vec<Sample>| {
        // A clip may start between keyframes; a player cannot decode those frames.
        if let Some((sample, picture)) = current.take() {
            if picture && (!samples.is_empty() || sample.sync) {
                samples.push(sample);
            }
        }
    };
    for (begin, end) in nal_ranges(&stream) {
        let nal = &stream[begin..end];
        let kind = nal[0] & 0x1f;
        if kind == 9 || current.is_none() {
            finish(&mut current, &mut samples);
            if let Some(&(_, pts, dts)) = stamps.iter().rev().find(|s| s.0 <= begin) {
                current = Some((Sample { data: Vec::new(), dts, cts_offset: pts.saturating_sub(dts) as u32, sync: false }, false));
            }
        }
        match kind {
            7 if sps.is_empty() => sps = nal.to_vec(),
            8 if pps.is_empty() => pps = nal.to_vec(),
            7..=9 => {}
            _ => {
                if let Some((sample, picture)) = current.as_mut() {
                    sample.sync |= kind == 5;
                    *picture |= kind == 1 || kind == 5;
                    sample.data.extend_from_slice(&(nal.len() as u32).to_be_bytes());
                    sample.data.extend_from_slice(nal);
                }
            }
        }
    }
    finish(&mut current, &mut samples);
    if samples.is_empty() || sps.len() < 4 || pps.is_empty() {
        return Err("no H.264 video in the clip".into());
    }
    Ok(Video { samples, sps, pps })
}

// ---------------------------------------------------------------------------
// AAC
// ---------------------------------------------------------------------------

struct Audio {
    frames: Vec<Vec<u8>>,
    /// PTS of the first frame, on the 90 kHz clock.
    start: u64,
    rate: u32,
    channels: u8,
    /// AudioSpecificConfig.
    config: [u8; 2],
}

fn audio_frames(units: &[Pes]) -> Res<Audio> {
    let start = units.iter().find_map(|u| u.pts).ok_or("no AAC audio in the clip")?;
    let mut frames = Vec::new();
    let (mut rate, mut channels, mut config) = (0, 0, [0u8; 2]);
    for unit in units {
        let d = &unit.data;
        let mut i = 0;
        while i + 7 <= d.len() {
            if d[i] != 0xff || d[i + 1] & 0xf0 != 0xf0 {
                i += 1;
                continue;
            }
            let header = if d[i + 1] & 1 == 1 { 7 } else { 9 };
            let length = usize::from(d[i + 3] & 3) << 11 | usize::from(d[i + 4]) << 3 | usize::from(d[i + 5] >> 5);
            let rate_index = (d[i + 2] >> 2) & 0xf;
            if length < header || i + length > d.len() || usize::from(rate_index) >= AAC_RATES.len() {
                break;
            }
            if frames.is_empty() {
                let object = (d[i + 2] >> 6) + 1;
                channels = (d[i + 2] & 1) << 2 | d[i + 3] >> 6;
                rate = AAC_RATES[usize::from(rate_index)];
                config = (u16::from(object) << 11 | u16::from(rate_index) << 7 | u16::from(channels) << 3).to_be_bytes();
            }
            frames.push(d[i + header..i + length].to_vec());
            i += length;
        }
    }
    if frames.is_empty() {
        return Err("no AAC audio in the clip".into());
    }
    Ok(Audio { frames, start, rate, channels, config })
}

// ---------------------------------------------------------------------------
// MP4 boxes
// ---------------------------------------------------------------------------

fn bx(kind: &[u8; 4], parts: &[&[u8]]) -> Vec<u8> {
    let size = 8 + parts.iter().map(|p| p.len()).sum::<usize>();
    let mut out = (size as u32).to_be_bytes().to_vec();
    out.extend_from_slice(kind);
    parts.iter().for_each(|p| out.extend_from_slice(p));
    out
}

/// A box with the version and flags word in front.
fn full(kind: &[u8; 4], flags: u32, parts: &[&[u8]]) -> Vec<u8> {
    let head = flags.to_be_bytes();
    let mut all: Vec<&[u8]> = vec![&head];
    all.extend_from_slice(parts);
    bx(kind, &all)
}

fn u32s(values: &[u32]) -> Vec<u8> {
    values.iter().flat_map(|v| v.to_be_bytes()).collect()
}

const MATRIX: [u32; 9] = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000];

/// Runs of equal values as (count, value) pairs.
fn runs(values: impl Iterator<Item = u32>) -> Vec<(u32, u32)> {
    let mut out: Vec<(u32, u32)> = Vec::new();
    for value in values {
        match out.last_mut() {
            Some((count, last)) if *last == value => *count += 1,
            _ => out.push((1, value)),
        }
    }
    out
}

fn pairs(runs: &[(u32, u32)]) -> Vec<u8> {
    runs.iter().flat_map(|&(a, b)| u32s(&[a, b])).collect()
}

struct TrackSpec {
    id: u32,
    audio: bool,
    timescale: u32,
    /// Media duration in `timescale` units.
    duration: u64,
    /// Where the track starts and how long it plays, in movie (90 kHz) units, and where in the media it starts.
    delay: u64,
    play: u64,
    media_start: u32,
    size: (u32, u32),
    entry: Vec<u8>,
    sizes: Vec<u32>,
    deltas: Vec<u32>,
    cts_offsets: Option<Vec<u32>>,
    sync: Option<Vec<u32>>,
    offset: u32,
}

fn trak(t: &TrackSpec) -> Vec<u8> {
    let (width, height) = t.size;
    let tkhd = full(
        b"tkhd",
        3,
        &[
            &u32s(&[0, 0, t.id, 0, (t.delay + t.play) as u32, 0, 0, 0, if t.audio { 0x0100_0000 } else { 0 }]),
            &u32s(&MATRIX),
            &u32s(&[width << 16, height << 16]),
        ],
    );
    let mut edits = Vec::new();
    if t.delay > 0 {
        edits.push(u32s(&[t.delay as u32, u32::MAX, 0x0001_0000]));
    }
    edits.push(u32s(&[t.play as u32, t.media_start, 0x0001_0000]));
    let elst = full(b"elst", 0, &[&(edits.len() as u32).to_be_bytes(), &edits.concat()]);
    let edts = bx(b"edts", &[&elst]);

    let mdhd = full(b"mdhd", 0, &[&u32s(&[0, 0, t.timescale, t.duration as u32]), &[0x55, 0xc4, 0, 0]]);
    let hdlr = full(
        b"hdlr",
        0,
        &[&[0; 4], if t.audio { b"soun" } else { b"vide" }, &[0; 12], &[0]],
    );
    let header = if t.audio { full(b"smhd", 0, &[&[0; 4]]) } else { full(b"vmhd", 1, &[&[0; 8]]) };
    let dinf = bx(b"dinf", &[&full(b"dref", 0, &[&1u32.to_be_bytes(), &full(b"url ", 1, &[])])]);

    let stsd = full(b"stsd", 0, &[&1u32.to_be_bytes(), &t.entry]);
    let delta_runs = runs(t.deltas.iter().copied());
    let stts = full(b"stts", 0, &[&(delta_runs.len() as u32).to_be_bytes(), &pairs(&delta_runs)]);
    let mut stbl = vec![stsd, stts];
    if let Some(offsets) = &t.cts_offsets {
        let r = runs(offsets.iter().copied());
        stbl.push(full(b"ctts", 0, &[&(r.len() as u32).to_be_bytes(), &pairs(&r)]));
    }
    if let Some(sync) = &t.sync {
        stbl.push(full(b"stss", 0, &[&(sync.len() as u32).to_be_bytes(), &u32s(sync)]));
    }
    stbl.push(full(b"stsc", 0, &[&u32s(&[1, 1, t.sizes.len() as u32, 1])]));
    stbl.push(full(b"stsz", 0, &[&u32s(&[0, t.sizes.len() as u32]), &u32s(&t.sizes)]));
    stbl.push(full(b"stco", 0, &[&u32s(&[1, t.offset])]));
    let stbl = bx(b"stbl", &stbl.iter().map(Vec::as_slice).collect::<Vec<_>>());

    let minf = bx(b"minf", &[&header, &dinf, &stbl]);
    let mdia = bx(b"mdia", &[&mdhd, &hdlr, &minf]);
    bx(b"trak", &[&tkhd, &edts, &mdia])
}

fn avc1(video: &Video, width: u32, height: u32) -> Vec<u8> {
    let mut config = vec![1, video.sps[1], video.sps[2], video.sps[3], 0xff, 0xe1];
    config.extend_from_slice(&(video.sps.len() as u16).to_be_bytes());
    config.extend_from_slice(&video.sps);
    config.push(1);
    config.extend_from_slice(&(video.pps.len() as u16).to_be_bytes());
    config.extend_from_slice(&video.pps);
    bx(
        b"avc1",
        &[
            &[0; 6],
            &1u16.to_be_bytes(),
            &[0; 16],
            &(width as u16).to_be_bytes(),
            &(height as u16).to_be_bytes(),
            &u32s(&[0x0048_0000, 0x0048_0000, 0]),
            &1u16.to_be_bytes(),
            &[0; 32],
            &0x0018u16.to_be_bytes(),
            &0xffffu16.to_be_bytes(),
            &bx(b"avcC", &[&config]),
        ],
    )
}

fn mp4a(audio: &Audio) -> Vec<u8> {
    let specific = [&[0x05, 2][..], &audio.config].concat();
    let decoder = [&[0x04, (13 + specific.len()) as u8, 0x40, 0x15, 0, 0, 0][..], &u32s(&[0, 0]), &specific].concat();
    let es = [&[0x03, (3 + decoder.len() + 3) as u8, 0, 0, 0][..], &decoder, &[0x06, 1, 2]].concat();
    bx(
        b"mp4a",
        &[
            &[0; 6],
            &1u16.to_be_bytes(),
            &[0; 8],
            &u16::from(audio.channels).to_be_bytes(),
            &16u16.to_be_bytes(),
            &[0; 4],
            &(audio.rate.min(65_535) << 16).to_be_bytes(),
            &full(b"esds", 0, &[&es]),
        ],
    )
}

fn moov(tracks: &[TrackSpec]) -> Vec<u8> {
    let duration = tracks.iter().map(|t| t.delay + t.play).max().unwrap_or(0) as u32;
    let mvhd = full(
        b"mvhd",
        0,
        &[
            &u32s(&[0, 0, CLOCK as u32, duration, 0x0001_0000]),
            &0x0100u16.to_be_bytes(),
            &[0; 10],
            &u32s(&MATRIX),
            &[0; 24],
            &(tracks.len() as u32 + 1).to_be_bytes(),
        ],
    );
    let traks: Vec<Vec<u8>> = tracks.iter().map(trak).collect();
    let mut parts: Vec<&[u8]> = vec![&mvhd];
    parts.extend(traks.iter().map(Vec::as_slice));
    bx(b"moov", &parts)
}

// ---------------------------------------------------------------------------
// Remux
// ---------------------------------------------------------------------------

/// A TS clip as an MP4 (`audio_only` false) or an M4A with just the sound (`audio_only` true).
pub fn remux(ts: &[u8], audio_only: bool) -> Res<Vec<u8>> {
    let (video_units, audio_units) = demux(ts)?;
    let video = if audio_only { None } else { Some(video_samples(&video_units)?) };
    let audio = match audio_frames(&audio_units) {
        Ok(audio) => Some(audio),
        Err(e) if audio_only => return Err(e),
        Err(_) => None,
    };

    // Everything is placed on one clock whose zero is the earliest presentation time of either track.
    let video_pts0 = video.as_ref().map(|v| v.samples[0].dts + u64::from(v.samples[0].cts_offset));
    let base = [video_pts0, audio.as_ref().map(|a| a.start)].into_iter().flatten().min().unwrap_or(0);

    let mut specs = Vec::new();
    let mut mdat: Vec<u8> = Vec::new();
    let mut offsets: Vec<usize> = Vec::new();

    if let Some(video) = &video {
        let first = &video.samples[0];
        let (width, height) = sps_size(&video.sps);
        let mut deltas: Vec<u32> = video.samples.windows(2).map(|w| w[1].dts.saturating_sub(w[0].dts).max(1) as u32).collect();
        deltas.push(deltas.last().copied().unwrap_or(3000));
        let duration: u64 = deltas.iter().map(|&d| u64::from(d)).sum();
        let lead = first.cts_offset;
        offsets.push(mdat.len());
        video.samples.iter().for_each(|s| mdat.extend_from_slice(&s.data));
        specs.push(TrackSpec {
            id: 1,
            audio: false,
            timescale: CLOCK as u32,
            duration,
            delay: (video_pts0.unwrap_or(base) - base).min(u64::from(u32::MAX)),
            play: duration.saturating_sub(u64::from(lead)),
            media_start: lead,
            size: (width, height),
            entry: avc1(video, width, height),
            sizes: video.samples.iter().map(|s| s.data.len() as u32).collect(),
            deltas,
            cts_offsets: video.samples.iter().any(|s| s.cts_offset != 0).then(|| video.samples.iter().map(|s| s.cts_offset).collect()),
            sync: Some(video.samples.iter().enumerate().filter(|(_, s)| s.sync).map(|(i, _)| i as u32 + 1).collect()),
            offset: 0,
        });
    }
    if let Some(audio) = &audio {
        let duration = audio.frames.len() as u64 * AAC_FRAME_SAMPLES;
        offsets.push(mdat.len());
        audio.frames.iter().for_each(|f| mdat.extend_from_slice(f));
        specs.push(TrackSpec {
            id: specs.len() as u32 + 1,
            audio: true,
            timescale: audio.rate,
            duration,
            delay: audio.start - base,
            play: duration * CLOCK / u64::from(audio.rate),
            media_start: 0,
            size: (0, 0),
            entry: mp4a(audio),
            sizes: audio.frames.iter().map(|f| f.len() as u32).collect(),
            deltas: vec![AAC_FRAME_SAMPLES as u32; audio.frames.len()],
            cts_offsets: None,
            sync: None,
            offset: 0,
        });
    }

    let ftyp = if audio_only {
        bx(b"ftyp", &[b"M4A ", &512u32.to_be_bytes(), b"M4A ", b"isom", b"iso2"])
    } else {
        bx(b"ftyp", &[b"isom", &512u32.to_be_bytes(), b"isom", b"iso2", b"avc1", b"mp41"])
    };
    // The chunk offsets depend on the size of `moov`, which does not depend on them.
    let moov_size = moov(&specs).len();
    let data_start = ftyp.len() + moov_size + 8;
    for (spec, offset) in specs.iter_mut().zip(offsets) {
        spec.offset = (data_start + offset) as u32;
    }

    let mut out = ftyp;
    out.extend_from_slice(&moov(&specs));
    out.extend_from_slice(&((mdat.len() + 8) as u32).to_be_bytes());
    out.extend_from_slice(b"mdat");
    out.extend_from_slice(&mdat);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nal_ranges_split_on_three_and_four_byte_start_codes() {
        let data = [0, 0, 0, 1, 0x67, 1, 2, 0, 0, 1, 0x68, 3, 0, 0, 0, 1, 0x65, 4];
        let units: Vec<&[u8]> = nal_ranges(&data).into_iter().map(|(a, b)| &data[a..b]).collect();
        assert_eq!(units, vec![&[0x67, 1, 2][..], &[0x68, 3][..], &[0x65, 4][..]]);
    }

    #[test]
    fn exp_golomb_codes_decode() {
        // 1 | 010 | 011 | 00100 -> 0, 1, 2, 3
        let mut r = Bits { data: &[0b1010_0110, 0b0100_0000], pos: 0 };
        assert_eq!((r.ue(), r.ue(), r.ue(), r.ue()), (0, 1, 2, 3));
    }

    #[test]
    fn a_stream_without_sync_bytes_is_refused() {
        assert!(remux(&[0; 376], false).is_err());
    }
}
