import { invoke } from "@tauri-apps/api/core";
import { toKickError } from "@/kick/errors";
import { t } from "@/i18n";

/** A song Shazam recognised. */
export interface RecognizedSong {
  title: string;
  artist: string;
  /** The song's page on shazam.com. */
  url: string | null;
  cover: string | null;
  apple_music: string | null;
}

/** Where to hear a song: Apple Music from Shazam itself, the rest as searches for its title and artist. */
export function songLinks(song: RecognizedSong): Array<{ id: "spotify" | "apple" | "youtube"; label: string; url: string }> {
  const query = encodeURIComponent(`${song.title} ${song.artist}`.trim());
  return [
    { id: "spotify", label: "Spotify", url: `https://open.spotify.com/search/${query}` },
    { id: "apple", label: t("Apple Music"), url: song.apple_music ?? `https://music.apple.com/search?term=${query}` },
    { id: "youtube", label: "YouTube", url: `https://www.youtube.com/results?search_query=${query}` },
  ];
}

/** Floats in -1…1 as 16-bit little-endian samples, the audio Shazam's fingerprint is made from. */
export function toPcm16(chunks: Float32Array[]): Uint8Array {
  const length = chunks.reduce((sum, c) => sum + c.length, 0);
  const view = new DataView(new ArrayBuffer(length * 2));
  let offset = 0;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      view.setInt16(offset, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
      offset += 2;
    }
  }
  return new Uint8Array(view.buffer);
}

/** A clip at `toRate` from one at `fromRate` (a higher rate), each output sample the mean of the input samples it covers: averaging keeps the highs from folding back as noise. */
export function downsample(chunk: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return chunk;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.round(chunk.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.round(i * ratio);
    const end = Math.min(chunk.length, Math.max(start + 1, Math.round((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += chunk[j] ?? 0;
    out[i] = sum / (end - start);
  }
  return out;
}

/** The loudest sample of 16-bit little-endian audio, 0–1. */
export function peakOfPcm16(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let peak = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
  return peak / 32768;
}

/** Sent as the request body as it is; Shazam has no public API, so the native layer talks to it. Null when it does not know the song. */
export async function recognizeSong(pcm: Uint8Array): Promise<RecognizedSong | null> {
  try {
    return await invoke<RecognizedSong | null>("recognize_song", pcm);
  } catch (error) {
    throw toKickError(error);
  }
}
