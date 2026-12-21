import { useSettings } from "@/features/settings/settings";
import { soundsMuted } from "./caseSounds";

/**
 * The 3D case drum's sounds, synthesised: a ratchet tick per card passing the marker, a whoosh, a snap when the drum settles, a deep
 * impact and a chord that grows with the rarity. Everything goes through a short reverb and a compressor, at the "Daily case volume"
 * setting; the case's mute button silences them.
 */

let ctx: AudioContext | null = null;
let bus: GainNode | null = null;

function audio(): { ac: AudioContext; out: GainNode } | null {
  try {
    if (!ctx || !bus) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      comp.connect(ctx.destination);
      // A short room: noise that dies away, as an impulse response.
      const len = Math.floor(ctx.sampleRate * 2.2);
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      }
      const reverb = ctx.createConvolver();
      reverb.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.45;
      reverb.connect(wet).connect(comp);
      bus = ctx.createGain();
      bus.connect(comp);
      const send = ctx.createGain();
      send.gain.value = 0.45;
      bus.connect(send).connect(reverb);
    }
    if (ctx.state === "suspended") void ctx.resume();
    bus.gain.value = 0.85 * useSettings.getState().caseVolume;
    return { ac: ctx, out: bus };
  } catch {
    return null;
  }
}

function envelope(gain: GainNode, t: number, attack: number, peak: number, decay: number): void {
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(type: OscillatorType, from: number, to: number | null, at: number, dur: number, peak: number, attack = 0.006): void {
  const a = audio();
  if (!a) return;
  const t = a.ac.currentTime + at;
  const osc = a.ac.createOscillator();
  const gain = a.ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  envelope(gain, t, attack, peak, dur);
  osc.connect(gain).connect(a.out);
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
}

function hiss(
  type: BiquadFilterType,
  from: number,
  to: number | null,
  at: number,
  dur: number,
  peak: number,
  q = 1,
  attack?: number,
): void {
  const a = audio();
  if (!a) return;
  const t = a.ac.currentTime + at;
  const buffer = a.ac.createBuffer(1, Math.floor(a.ac.sampleRate * (dur + 0.1)), a.ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = a.ac.createBufferSource();
  source.buffer = buffer;
  const filter = a.ac.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  const gain = a.ac.createGain();
  envelope(gain, t, attack ?? Math.min(0.05, dur / 3), peak, dur);
  source.connect(filter).connect(gain).connect(a.out);
  source.start(t);
}

const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
const quiet = () => soundsMuted() || useSettings.getState().caseVolume <= 0;

export const drumSounds = {
  /** A card passes the marker; `level` is its rarity (0 common … 5 mythic), `strength` louder near the end. */
  tick(level: number, strength = 1): void {
    if (quiet()) return;
    const f = 170 + level * 60;
    hiss("highpass", 3400, null, 0, 0.025, 0.26 * strength, 1, 0.001);
    tone("sine", f * 1.7, f, 0, 0.08, 0.26 * strength, 0.001);
    tone("triangle", f * 3.2, f * 2, 0, 0.04, 0.08 * strength, 0.001);
  },
  snap(): void {
    if (quiet()) return;
    hiss("highpass", 2500, null, 0, 0.03, 0.4, 1, 0.001);
    tone("square", 160, 60, 0, 0.06, 0.12, 0.001);
  },
  whoosh(dur = 1.2, high = 3800, peak = 0.22): void {
    if (quiet()) return;
    hiss("bandpass", 240, high, 0, dur, peak, 1.1, dur * 0.6);
  },
  impact(level: number): void {
    if (quiet()) return;
    const k = 0.7 + level * 0.1;
    tone("sine", 120, 30, 0, 1.4, 0.9 * k, 0.003);
    tone("sine", 58, 28, 0.01, 1.8, 0.6 * k, 0.01);
    hiss("lowpass", 1600, 90, 0, 0.5, 0.35 * k, 1, 0.002);
    hiss("highpass", 5200, 7000, 0, 1.6 + level * 0.3, 0.14 + level * 0.03, 0.6, 0.004);
  },
  chime(level: number): void {
    if (quiet()) return;
    const notes = 3 + level;
    for (let i = 0; i < notes; i++) {
      const f = SCALE[Math.min(i + (level > 3 ? 2 : 0), SCALE.length - 1)] ?? 880;
      tone("sine", f, null, 0.05 + i * 0.085, 2.2, 0.17, 0.004);
      tone("triangle", f * 2, null, 0.05 + i * 0.085, 1.2, 0.045, 0.004);
    }
    if (level >= 2)
      for (let i = 0; i < 8 + level * 6; i++)
        tone("sine", 2400 + Math.random() * 5200, null, 0.25 + Math.random() * 1.4, 0.4 + Math.random() * 0.8, 0.045, 0.004);
    if (level >= 4) {
      tone("sawtooth", 196, null, 0.05, 2.6, 0.05, 0.4);
      tone("sawtooth", 294, null, 0.05, 2.6, 0.04, 0.4);
    }
  },
};
