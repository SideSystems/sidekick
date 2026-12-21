/**
 * A Geiger counter's ticking as a WAV, made in code rather than shipped as a file (the Metro 2039 announcement plays it under
 * its credits): clicks at random, as decays come, `rate(t)` a second on average at second `t`.
 */
const SAMPLE_RATE = 22050;

export function geigerWav(seconds: number, rate: (t: number) => number, rand: () => number = Math.random): Blob {
  const samples = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
  for (let t = 0; ;) {
    t += -Math.log(1 - rand()) / Math.max(0.01, rate(t));
    const at = Math.floor(t * SAMPLE_RATE);
    if (at >= samples.length) break;
    // A click: a few ms of noise dying away fast, each a little louder or softer.
    const level = 0.5 + rand() * 0.5;
    const length = Math.floor(0.004 * SAMPLE_RATE);
    for (let i = 0; i < length && at + i < samples.length; i++) samples[at + i]! += (rand() * 2 - 1) * level * Math.exp(-i / (length / 5));
  }
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([view], { type: "audio/wav" });
}
