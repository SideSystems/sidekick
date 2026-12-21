import { t } from "@/i18n";

/**
 * Keystroke sounds for the message box, synthesized with Web Audio (no files). They are built from damped,
 * tuned resonances ("modal" synthesis: a few sine partials that ring out and fade, like a wooden block, a glass
 * or a kalimba tine) rather than raw noise, which is what makes them soft and satisfying instead of harsh. Every
 * press varies a little in pitch and loudness so a run of keys doesn't sound like one sample on repeat; Space,
 * Enter and Backspace sound lower.
 */
interface Partial {
  /** Frequency relative to the sound's base. */
  ratio: number;
  /** Relative loudness, 0–1. */
  level: number;
  /** Seconds the partial takes to fade out. */
  decay: number;
}

interface Voice {
  /** Base frequency in Hz. */
  base: number;
  partials: readonly Partial[];
  /** Each key picks one of these (multiples of `base`), so typing plays a little melody. */
  scale?: readonly number[];
  /** The pitch starts at `from` × base and settles on base within `over` seconds (a thump, a drip, a pop). */
  glide?: { from: number; over: number };
  /** A short, quiet burst of filtered noise at the start: the "touch" of the key. */
  touch?: { hz: number; q: number; dur: number; level: number };
  /** Evens out how loud the sounds are against each other. */
  gain: number;
}

export const TYPING_SOUNDS = [
  {
    id: "bubble",
    label: "Bubble",
    voice: { base: 380, partials: [{ ratio: 1, level: 0.8, decay: 0.07 }], glide: { from: 1, over: 0.07 }, gain: 1 },
    /** The first sound: a plain tone that glides up, kept as it was. */
    rise: { to: 900 },
  },
  {
    id: "thock",
    label: "Thock",
    voice: {
      base: 150,
      partials: [
        { ratio: 1, level: 1, decay: 0.11 },
        { ratio: 2.05, level: 0.4, decay: 0.06 },
        { ratio: 3.3, level: 0.18, decay: 0.035 },
      ],
      glide: { from: 1.25, over: 0.03 },
      touch: { hz: 700, q: 0.7, dur: 0.01, level: 0.3 },
      gain: 1.1,
    },
  },
  {
    id: "drop",
    get label() {
      return t("Water drop");
    },
    voice: {
      base: 1300,
      partials: [
        { ratio: 1, level: 1, decay: 0.14 },
        { ratio: 2, level: 0.12, decay: 0.06 },
      ],
      glide: { from: 0.6, over: 0.045 },
      gain: 0.7,
    },
  },
  {
    id: "kalimba",
    label: "Kalimba",
    voice: {
      base: 523,
      partials: [
        { ratio: 1, level: 1, decay: 0.38 },
        { ratio: 6.3, level: 0.14, decay: 0.07 },
        { ratio: 15.8, level: 0.05, decay: 0.03 },
      ],
      scale: [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2],
      gain: 0.7,
    },
  },
  {
    id: "glass",
    label: "Glass",
    voice: {
      base: 2100,
      partials: [
        { ratio: 1, level: 0.8, decay: 0.16 },
        { ratio: 2.76, level: 0.45, decay: 0.1 },
        { ratio: 5.4, level: 0.2, decay: 0.06 },
        { ratio: 8.9, level: 0.08, decay: 0.03 },
      ],
      gain: 0.4,
    },
  },
  {
    id: "wood",
    get label() {
      return t("Wood block");
    },
    voice: {
      base: 780,
      partials: [
        { ratio: 1, level: 1, decay: 0.05 },
        { ratio: 2.4, level: 0.35, decay: 0.03 },
        { ratio: 4.1, level: 0.12, decay: 0.02 },
      ],
      glide: { from: 1.04, over: 0.01 },
      touch: { hz: 2500, q: 2, dur: 0.006, level: 0.25 },
      gain: 0.8,
    },
  },
  {
    id: "pop",
    get label() {
      return t("Soft pop");
    },
    voice: {
      base: 330,
      partials: [
        { ratio: 1, level: 1, decay: 0.07 },
        { ratio: 2, level: 0.15, decay: 0.04 },
      ],
      glide: { from: 0.6, over: 0.03 },
      gain: 0.9,
    },
  },
] as const satisfies ReadonlyArray<{ id: string; label: string; voice: Voice; rise?: { to: number } }>;

export type TypingSoundId = (typeof TYPING_SOUNDS)[number]["id"];
export const TYPING_SOUND_IDS = TYPING_SOUNDS.map((s) => s.id) as [TypingSoundId, ...TypingSoundId[]];

/** Pitch and loudness of the key kinds, relative to a letter. */
const KEY_VOICE = {
  letter: { pitch: 1, level: 1 },
  space: { pitch: 0.78, level: 1.1 },
  enter: { pitch: 0.65, level: 1.15 },
  backspace: { pitch: 0.88, level: 0.85 },
} as const;
export type TypingKey = keyof typeof KEY_VOICE;

/** Which sound a key makes; null for keys that make none (arrows, modifiers, shortcuts). */
export function typingKeyKind(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): TypingKey | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === " ") return "space";
  if (event.key === "Enter") return "enter";
  if (event.key === "Backspace" || event.key === "Delete") return "backspace";
  return event.key.length === 1 ? "letter" : null;
}

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;
const MASTER = 0.6;
/** Volume curve, so low values stay usable. */
const loudness = (volume: number) => Math.pow(volume, 1.6);
/** A held key repeats fast; this keeps it from becoming a buzz. */
const MIN_GAP_MS = 22;
let lastPlayed = 0;

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noise) return noise;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.1), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise = buffer;
  return buffer;
}

/** Plays one keystroke at 0–1 volume. `force` skips the repeat guard (previews in settings). */
export function playKeystroke(id: TypingSoundId, volume: number, key: TypingKey = "letter", force = false): void {
  const now = performance.now();
  if (volume <= 0 || (!force && now - lastPlayed < MIN_GAP_MS)) return;
  lastPlayed = now;
  const sound = TYPING_SOUNDS.find((s) => s.id === id) ?? TYPING_SOUNDS[0];
  const voice: Voice = sound.voice;
  const rise = "rise" in sound ? sound.rise : undefined;
  context ??= new AudioContext({ latencyHint: "interactive" });
  const ctx = context;
  if (ctx.state !== "running") void ctx.resume().catch(() => undefined);

  const kind = KEY_VOICE[key];
  const note = voice.scale ? voice.scale[Math.floor(Math.random() * voice.scale.length)]! : 1;
  const base = voice.base * note * kind.pitch * (0.95 + Math.random() * 0.1);
  const level = voice.gain * kind.level * (0.92 + Math.random() * 0.16);
  const master = ctx.createGain();
  master.gain.value = MASTER * loudness(volume) * level;
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.005;

  for (const partial of voice.partials) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const freq = base * partial.ratio;
    const end = t0 + partial.decay;
    if (rise) {
      // The plain bubble: one tone that glides up over its whole length.
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(rise.to * kind.pitch, end);
    } else if (voice.glide) {
      osc.frequency.setValueAtTime(freq * voice.glide.from, t0);
      osc.frequency.exponentialRampToValueAtTime(freq, t0 + voice.glide.over);
    } else {
      osc.frequency.value = freq;
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(partial.level, t0 + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(master);
    osc.start(t0);
    osc.stop(end + 0.02);
  }

  if (voice.touch) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = voice.touch.hz * kind.pitch;
    filter.Q.value = voice.touch.q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(voice.touch.level, t0 + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + voice.touch.dur);
    source.connect(filter).connect(gain).connect(master);
    source.start(t0, Math.random() * 0.05, voice.touch.dur + 0.01);
  }
}
