/** The sound of a daily box: one finished track per rarity, mixed to the times in {@link file://./boxShow.ts}. */
import { soundsMuted } from "@/features/rewards/caseSounds";
import { useSettings } from "@/features/settings/settings";
import { SHOW } from "./boxShow";
import type { Rarity } from "./looks";

const RARITIES: readonly Rarity[] = ["common", "rare", "epic", "legendary"];
/** The tracks begin this long before the moment the piece is known. */
export const LEAD_MS = 850;

/** When to start a track, in seconds from now, and where in it. `gone`: milliseconds since the piece was known; negative before it. */
export function trackAt(gone: number): { in: number; offset: number } {
  const at = (LEAD_MS + gone) / 1000;
  return { in: Math.max(0, -at), offset: Math.max(0, at) };
}

export interface BoxSounds {
  /** The click: the beginning that all tracks share, until the server has answered. */
  begin(): void;
  /** Plays from the moment `gone`, instead of what plays now. */
  play(rarity: Rarity, gone: number): void;
  /** Nothing came: the box stays shut. */
  stop(): void;
  /** Reads the volume and the mute button again. */
  applyVolume(): void;
  dispose(): void;
}

/** Without a sound card, or without the files, the box opens silently. */
export function createBoxSounds(): BoxSounds | null {
  let context: AudioContext;
  try {
    context = new AudioContext({ latencyHint: "interactive" });
  } catch {
    return null;
  }
  const volume = () => (soundsMuted() ? 0 : useSettings.getState().caseVolume);
  const master = new GainNode(context, { gain: volume() });
  master.connect(context.destination);
  const tracks = new Map<Rarity, AudioBuffer>();
  for (const rarity of RARITIES)
    void fetch(`/sounds/box/${rarity}.mp3`)
      .then((response) => response.arrayBuffer())
      .then((bytes) => context.decodeAudioData(bytes))
      .then((track) => tracks.set(rarity, track))
      .catch(() => undefined);

  let playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  const fadeOut = (seconds: number) => {
    playing?.gain.gain.setTargetAtTime(0, context.currentTime, seconds / 4);
    playing?.source.stop(context.currentTime + seconds);
    playing = null;
  };
  const start = (rarity: Rarity, at: { in: number; offset: number }) => {
    void context.resume();
    fadeOut(0.12);
    const buffer = tracks.get(rarity);
    if (!buffer) return;
    const source = new AudioBufferSourceNode(context, { buffer });
    const gain = new GainNode(context, { gain: 0 });
    // Begun in its middle, a sound would click.
    gain.gain.setTargetAtTime(1, context.currentTime + at.in, 0.015);
    source.connect(gain).connect(master);
    source.start(context.currentTime + at.in, at.offset);
    playing = { source, gain };
  };
  return {
    begin() {
      start("common", { in: 0, offset: 0 });
      // The first beat belongs to the piece.
      playing?.gain.gain.setTargetAtTime(0, context.currentTime + (LEAD_MS + SHOW.beats[0]!) / 1000 - 0.4, 0.08);
    },
    play: (rarity, gone) => start(rarity, trackAt(gone)),
    stop: () => fadeOut(0.4),
    applyVolume() {
      master.gain.setTargetAtTime(volume(), context.currentTime, 0.03);
    },
    dispose() {
      fadeOut(0.3);
      setTimeout(() => void context.close(), 400);
    },
  };
}
