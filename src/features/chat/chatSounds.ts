/**
 * Notification sounds for mentions and highlight words, synthesized with Web
 * Audio (no files).
 * Autoplay is allowed in this app, so the context plays without a click.
 */
interface Note {
  /** Seconds after the sound starts. */
  at: number;
  freq: number;
  /** Frequency the note glides to by its end. */
  to?: number;
  dur: number;
  type?: OscillatorType;
  /** Relative loudness of this note, 0–1. */
  level?: number;
  attack?: number;
}

export const SOUNDS = [
  { id: "ping", label: "Ping", notes: [{ at: 0, freq: 1200, dur: 0.16 }] },
  {
    id: "chime",
    label: "Chime",
    notes: [
      { at: 0, freq: 880, dur: 0.22 },
      { at: 0.09, freq: 1320, dur: 0.32 },
    ],
  },
  { id: "pop", label: "Pop", notes: [{ at: 0, freq: 320, to: 980, dur: 0.07, level: 0.9 }] },
  { id: "drop", label: "Drop", notes: [{ at: 0, freq: 1500, to: 520, dur: 0.18 }] },
  {
    id: "bell",
    label: "Bell",
    notes: [
      { at: 0, freq: 1568, dur: 0.9, type: "triangle", level: 0.7 },
      { at: 0, freq: 3136, dur: 0.45, level: 0.2 },
    ],
  },
  {
    id: "coin",
    label: "Coin",
    notes: [
      { at: 0, freq: 988, dur: 0.08, type: "square", level: 0.3 },
      { at: 0.08, freq: 1319, dur: 0.3, type: "square", level: 0.3 },
    ],
  },
  { id: "blip", label: "Blip", notes: [{ at: 0, freq: 740, dur: 0.06, type: "triangle", level: 0.8 }] },
  {
    id: "alert",
    label: "Alert",
    notes: [
      { at: 0, freq: 1046, dur: 0.09, type: "triangle" },
      { at: 0.12, freq: 1046, dur: 0.09, type: "triangle" },
      { at: 0.24, freq: 1397, dur: 0.16, type: "triangle" },
    ],
  },
  { id: "soft", label: "Soft", notes: [{ at: 0, freq: 660, dur: 0.5, attack: 0.06, level: 0.8 }] },
] as const satisfies ReadonlyArray<{ id: string; label: string; notes: readonly Note[] }>;

export type SoundId = (typeof SOUNDS)[number]["id"];
export const SOUND_IDS = SOUNDS.map((s) => s.id) as [SoundId, ...SoundId[]];

let context: AudioContext | null = null;
/** At most one sound per this interval, so a burst of matches doesn't stack. */
const MIN_GAP_MS = 400;
let lastPlayed = 0;
const MASTER = 0.5;
/** Volume curve, so low values stay usable. */
const loudness = (volume: number) => Math.pow(volume, 1.6);

/** Plays a sound at 0–1 volume. `force` skips the anti-burst gap (previews in settings). */
export function playSound(id: SoundId, volume: number, force = false): void {
  const now = performance.now();
  if (volume <= 0 || (!force && now - lastPlayed < MIN_GAP_MS)) return;
  lastPlayed = now;
  const sound = SOUNDS.find((s) => s.id === id) ?? SOUNDS[0];
  context ??= new AudioContext();
  const ctx = context;
  void ctx.resume().catch(() => undefined);
  const master = ctx.createGain();
  master.gain.value = MASTER * loudness(volume);
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.01;
  for (const n of sound.notes as readonly Note[]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type ?? "sine";
    const start = t0 + n.at;
    const end = start + n.dur;
    osc.frequency.setValueAtTime(n.freq, start);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, end);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(n.level ?? 1, start + (n.attack ?? 0.005));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}
