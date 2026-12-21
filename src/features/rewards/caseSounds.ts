/**
 * Case opening sounds, synthesised (no audio files): a tick per item passing
 * the marker, a whoosh on unlock and a chime on the reveal that grows with
 * the rarity. Muting is remembered per device.
 */

import { useSettings } from "@/features/settings/settings";

const MUTE_KEY = "case-sounds-muted";
const MASTER = 0.45;

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function soundsMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSoundsMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Not remembered; harmless.
  }
}

function out(ac: AudioContext, volume: number): GainNode {
  const gain = ac.createGain();
  gain.gain.value = MASTER * volume * useSettings.getState().caseVolume;
  gain.connect(ac.destination);
  return gain;
}

function noise(ac: AudioContext, seconds: number): AudioBufferSourceNode {
  const buffer = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * seconds)), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ac.createBufferSource();
  source.buffer = buffer;
  return source;
}

/** The click of an item passing the marker; `speed` 0..1 makes fast ticks lighter. */
export function playTick(speed = 0): void {
  if (soundsMuted()) return;
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const master = out(ac, 0.5 - speed * 0.2);

  const click = noise(ac, 0.03);
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 2600 + Math.random() * 500;
  band.Q.value = 6;
  const env = ac.createGain();
  env.gain.setValueAtTime(1, t);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  click.connect(band).connect(env).connect(master);
  click.start(t);

  const knock = ac.createOscillator();
  knock.type = "triangle";
  knock.frequency.setValueAtTime(900, t);
  knock.frequency.exponentialRampToValueAtTime(380, t + 0.04);
  const knockEnv = ac.createGain();
  knockEnv.gain.setValueAtTime(0.5, t);
  knockEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  knock.connect(knockEnv).connect(master);
  knock.start(t);
  knock.stop(t + 0.06);
}

/** The case unlocking: a latch clack and a rising whoosh. */
export function playUnlock(): void {
  if (soundsMuted()) return;
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const master = out(ac, 0.7);

  const whoosh = noise(ac, 0.7);
  const low = ac.createBiquadFilter();
  low.type = "bandpass";
  low.Q.value = 1.2;
  low.frequency.setValueAtTime(300, t);
  low.frequency.exponentialRampToValueAtTime(3200, t + 0.55);
  const env = ac.createGain();
  env.gain.setValueAtTime(0.001, t);
  env.gain.exponentialRampToValueAtTime(0.6, t + 0.25);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  whoosh.connect(low).connect(env).connect(master);
  whoosh.start(t);

  const latch = ac.createOscillator();
  latch.type = "square";
  latch.frequency.setValueAtTime(180, t);
  latch.frequency.exponentialRampToValueAtTime(70, t + 0.08);
  const latchEnv = ac.createGain();
  latchEnv.gain.setValueAtTime(0.35, t);
  latchEnv.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  latch.connect(latchEnv).connect(master);
  latch.start(t);
  latch.stop(t + 0.12);
}

const RANK: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };

/** The reveal: a chime that gets longer, higher and shinier with the rarity. */
export function playReveal(rarity: string): void {
  if (soundsMuted()) return;
  const ac = audio();
  if (!ac) return;
  const rank = RANK[rarity.toLowerCase()] ?? 0;
  const t = ac.currentTime;
  const master = out(ac, 0.55 + rank * 0.06);
  // A major arpeggio from C5, a note longer per rarity step.
  const steps = [0, 4, 7, 12, 16, 19, 24];
  const notes = steps.slice(0, 2 + rank);
  const gap = rank >= 4 ? 0.09 : 0.11;
  notes.forEach((semi, i) => {
    const start = t + i * gap;
    const freq = 523.25 * Math.pow(2, semi / 12);
    for (const [type, detune, level] of [
      ["triangle", 0, 0.5],
      ["sine", 1200, 0.18],
    ] as const) {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const env = ac.createGain();
      env.gain.setValueAtTime(0.001, start);
      env.gain.exponentialRampToValueAtTime(level, start + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, start + 0.9 + rank * 0.15);
      osc.connect(env).connect(master);
      osc.start(start);
      osc.stop(start + 1.2 + rank * 0.15);
    }
  });
  // Legendary and up: a shimmer on top.
  if (rank >= 4) {
    const shimmer = noise(ac, 1.6);
    const high = ac.createBiquadFilter();
    high.type = "highpass";
    high.frequency.value = 6000;
    const env = ac.createGain();
    const start = t + notes.length * gap;
    env.gain.setValueAtTime(0.001, start);
    env.gain.exponentialRampToValueAtTime(0.25, start + 0.1);
    env.gain.exponentialRampToValueAtTime(0.001, start + 1.5);
    shimmer.connect(high).connect(env).connect(master);
    shimmer.start(start);
  }
}
