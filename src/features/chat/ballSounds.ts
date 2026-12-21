/** Rubber-ball knocks for the prediction balls: quiet, and louder for harder knocks. */
const LEVEL = 0.15;
/** At most one knock per this many ms, so a pile of balls dropping does not turn into a rattle. */
const MIN_GAP_MS = 30;
const MUTE_KEY = "ball-sounds-muted";

let ctx: AudioContext | null = null;
let lastAt = 0;
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();

/** For `useSyncExternalStore`: whether the balls are silent (remembered on this device). */
export const ballSoundsMuted = { get: () => muted, subscribe: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)) };

export function setBallSoundsMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(MUTE_KEY, value ? "1" : "0");
  } catch {
    // Not remembered; harmless.
  }
  listeners.forEach((fn) => fn());
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

// A rubber ball is a short, round thump: a low tone that drops fast, with a faint octave and no ringing.
const RUBBER_PARTIALS = [
  { ratio: 1, level: 1, decay: 0.09 },
  { ratio: 2, level: 0.22, decay: 0.045 },
] as const;

let noise: AudioBuffer | null = null;

/** One rubbery thump at `when` (audio time); `level` 0..1. */
function thump(ac: AudioContext, when: number, base: number, level: number, pan: number): void {
  const out = ac.createGain();
  out.gain.value = LEVEL * level;
  const soft = ac.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 1800;
  const panner = ac.createStereoPanner();
  panner.pan.value = pan;
  out.connect(soft).connect(panner).connect(ac.destination);
  for (const { ratio, level: partial, decay } of RUBBER_PARTIALS) {
    const osc = ac.createOscillator();
    osc.type = "sine";
    // The pitch drops as the rubber squashes: the "boing".
    osc.frequency.setValueAtTime(base * ratio * 1.6, when);
    osc.frequency.exponentialRampToValueAtTime(base * ratio, when + 0.04);
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(partial, when + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(env).connect(out);
    osc.start(when);
    osc.stop(when + decay + 0.02);
  }
  // A soft muffled tap of the hit itself.
  noise ??= (() => {
    const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.02), ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  })();
  const tap = ac.createBufferSource();
  tap.buffer = noise;
  const band = ac.createBiquadFilter();
  band.type = "lowpass";
  band.frequency.value = 900;
  const tapEnv = ac.createGain();
  tapEnv.gain.setValueAtTime(0.35, when);
  tapEnv.gain.exponentialRampToValueAtTime(0.0001, when + 0.012);
  tap.connect(band).connect(tapEnv).connect(out);
  tap.start(when);
}

/**
 * `speed` is the impact in the pit's units (px per frame), `radius` the ball's. A rubber ball knocking: a bigger ball is
 * lower, every knock differs a little, and a hard one bounces: a quieter second thump follows it.
 */
export function playBallKnock(speed: number, radius: number): void {
  const now = performance.now();
  if (muted || now - lastAt < MIN_GAP_MS) return;
  lastAt = now;
  try {
    ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
    const t = ctx.currentTime + 0.005;
    const strength = Math.min(1, speed / 12);
    const base = (420 - radius * 45) * rand(0.85, 1.2);
    const pan = rand(-0.5, 0.5);
    const level = (0.2 + strength * 0.8) * rand(0.75, 1.1);
    thump(ctx, t, base, level, pan);
    if (strength > 0.45) thump(ctx, t + rand(0.05, 0.08), base * rand(0.95, 1.05), level * rand(0.3, 0.45), pan);
  } catch {
    // No audio device: the pit is just silent.
  }
}
