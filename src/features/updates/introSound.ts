/** One dot's tap: when (ms from the start), where across the window (-1 to 1), and what it lands on. */
export interface Tap {
  at: number;
  pan: number;
  kind: "loose" | "logo" | "word";
}

/** The notes the dots of the name knock in, left to right, and the chord they end on: D with its ninth. */
const SCALE = [146.83, 220, 293.66, 329.63, 440, 493.88, 587.33, 659.25];
const CHORD = [73.42, 146.83, 220, 329.63, 369.99, 440];

/** Adds a struck bead to a stereo buffer: a tone and its glassy overtone, dying away in `ms`. */
function strike(buffer: AudioBuffer, at: number, pan: number, hz: number, ms: number, level: number, overtone: number): void {
  const rate = buffer.sampleRate;
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const from = Math.round((at / 1000) * rate);
  const fade = (ms / 1000) * rate;
  const [l, r] = [level * Math.sqrt((1 - pan) / 2), level * Math.sqrt((1 + pan) / 2)];
  for (let i = 0; i < fade * 5 && from + i < left.length; i++) {
    if (from + i < 0) continue;
    const t = (i / rate) * Math.PI * 2;
    const soft = Math.min(1, i / 24);
    const sample = soft * (Math.sin(t * hz) * Math.exp(-i / fade) + overtone * Math.sin(t * hz * 2.76) * Math.exp((-i / fade) * 3));
    left[from + i]! += sample * l;
    right[from + i]! += sample * r;
  }
}

/** A dot coming loose, or joining the logo. */
function grain(buffer: AudioBuffer, at: number, pan: number, kind: "loose" | "logo"): void {
  const level = 0.35 + Math.random() * 0.65;
  if (kind === "loose") strike(buffer, at, pan * 0.8, 500 + Math.random() * 900, 5, level * 0.05, 0.7);
  else strike(buffer, at, pan * 0.8, 1700 + Math.random() * 2600, 7, level * 0.055, 0.5);
}

/**
 * The SIDEKICK intro's sound: nothing but the dots themselves. Every tap is a small glass bead, dull as it comes loose, bright as it
 * joins the logo, a soft wooden knock as it lands in the name; a warm chord swells up under the finished name. Returns how to end it
 * early.
 */
export function playIntroSound(taps: Tap[], landed: number, volume: number): () => void {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.ceil(((landed + 2600) / 1000) * rate), rate);
  for (const { at, pan, kind } of taps) {
    if (kind !== "word") grain(buffer, at, pan, kind);
    else {
      const note = SCALE[Math.min(7, Math.floor(((pan + 1) / 2) * 8))]!;
      strike(buffer, at, pan * 0.8, note, 16, (0.35 + Math.random() * 0.65) * 0.05, 0.12);
    }
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const master = ctx.createGain();
  master.gain.value = volume;
  source.connect(master);
  master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  const start = ctx.currentTime + 0.02;
  source.start(start);

  // The chord: two slightly detuned voices to a note, one on each side. The filter opens as it swells and closes as it fades, which
  // makes it breathe rather than ring.
  const from = start + (landed - 260) / 1000;
  const swell = ctx.createGain();
  swell.gain.setValueAtTime(0, from);
  swell.gain.linearRampToValueAtTime(0.085, from + 0.42);
  swell.gain.setTargetAtTime(0, from + 0.6, 0.62);
  const warmth = ctx.createBiquadFilter();
  warmth.type = "lowpass";
  warmth.Q.value = 0.4;
  warmth.frequency.setValueAtTime(160, from);
  warmth.frequency.exponentialRampToValueAtTime(1500, from + 0.45);
  warmth.frequency.exponentialRampToValueAtTime(220, from + 2.6);
  // A soft hall behind it.
  const hall = ctx.createConvolver();
  const echo = ctx.createBuffer(2, rate * 2.4, rate);
  for (const channel of [0, 1]) {
    const samples = echo.getChannelData(channel);
    let soft = 0;
    for (let n = 0; n < samples.length; n++) {
      soft += (Math.random() * 2 - 1 - soft) * 0.22;
      samples[n] = soft * (1 - n / samples.length) ** 2.6;
    }
  }
  hall.buffer = echo;
  const behind = ctx.createGain();
  behind.gain.value = 0.7;
  warmth.connect(swell).connect(master);
  swell.connect(hall).connect(behind).connect(master);
  for (const hz of CHORD) {
    for (const side of [-1, 1]) {
      const voice = ctx.createOscillator();
      // The lowest note is a plain hum, felt more than heard.
      voice.type = hz < 100 ? "sine" : "sawtooth";
      voice.frequency.value = hz;
      voice.detune.value = side * 6;
      const place = ctx.createStereoPanner();
      place.pan.value = hz < 100 ? 0 : side * 0.6;
      const level = ctx.createGain();
      level.gain.value = hz < 100 ? 2.2 : 1;
      voice.connect(level).connect(place).connect(warmth);
      voice.start(from);
      voice.stop(from + 4);
    }
  }

  const end = setTimeout(() => void ctx.close(), landed + 6000);
  return () => {
    clearTimeout(end);
    if (ctx.state === "closed") return;
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
    setTimeout(() => void ctx.close(), 400);
  };
}
