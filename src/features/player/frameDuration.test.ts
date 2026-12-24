import { describe, expect, it } from "vitest";
import { LastFrameFixer } from "./frameDuration";

function box(name: string, ...parts: Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(new TextEncoder().encode(name), 4);
  let at = 8;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A piece as hls.js writes it: moof(mfhd, traf(tfhd, tfdt, trun)) + mdat. */
function piece(durations: number[], flags = 0x01000f01): Uint8Array {
  const trun = new Uint8Array(12 + durations.length * 16);
  const view = new DataView(trun.buffer);
  view.setUint32(0, flags);
  view.setUint32(4, durations.length);
  durations.forEach((d, i) => {
    view.setUint32(12 + i * 16, d);
    view.setUint32(16 + i * 16, 5000 + i);
  });
  const moof = box(
    "moof",
    box("mfhd", new Uint8Array(8)),
    box("traf", box("tfhd", new Uint8Array(8)), box("tfdt", new Uint8Array(12)), box("trun", trun)),
  );
  const mdat = box("mdat", new Uint8Array(64).fill(7));
  const out = new Uint8Array(moof.length + mdat.length);
  out.set(moof);
  out.set(mdat, moof.length);
  return out;
}

function durationsOf(data: Uint8Array, frames: number): number[] {
  const at = new TextDecoder("latin1").decode(data).indexOf("trun") + 4 + 12;
  const view = new DataView(data.buffer, data.byteOffset);
  return Array.from({ length: frames }, (_, i) => view.getUint32(at + i * 16));
}

describe("LastFrameFixer", () => {
  it("raises a last frame so short that Chromium would drop everything up to the next keyframe", () => {
    const fixer = new LastFrameFixer();
    fixer.fix(piece([1530, 1440, 1530, 1530]));
    // Recorded on Kick: the next frame came 1530 later, more than twice 360.
    const short = piece([1530, 1530, 360]);
    fixer.fix(short);
    const [a, b, last] = durationsOf(short, 3);
    expect([a, b]).toEqual([1530, 1530]);
    expect(last! * 2).toBeGreaterThan(1530);
  });

  it("knows the usual duration from earlier pieces when this one has a single frame", () => {
    const fixer = new LastFrameFixer();
    fixer.fix(piece([1500, 1500, 1500]));
    const single = piece([270]);
    fixer.fix(single);
    expect(durationsOf(single, 1)).toEqual([1500]);
  });

  it("learns anew after a quality switch, which may change the frame rate", () => {
    const fixer = new LastFrameFixer();
    fixer.fix(piece([3000, 3000, 3000]));
    fixer.fix(box("moov", new Uint8Array(8)));
    const single = piece([1500]);
    fixer.fix(single);
    expect(durationsOf(single, 1)).toEqual([1500]);
  });

  it("changes nothing but that one number", () => {
    const fixer = new LastFrameFixer();
    const data = piece([1500, 1500, 300]);
    const before = data.slice();
    fixer.fix(data);
    const changed = [...data.keys()].filter((i) => data[i] !== before[i]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.at(-1)! - changed[0]!).toBeLessThan(4);
  });

  it("leaves normal and longer last frames alone", () => {
    const fixer = new LastFrameFixer();
    const normal = piece([1500, 1500, 1500]);
    const long = piece([1500, 1500, 9000]);
    fixer.fix(normal);
    fixer.fix(long);
    expect(durationsOf(normal, 3)).toEqual([1500, 1500, 1500]);
    expect(durationsOf(long, 3)).toEqual([1500, 1500, 9000]);
  });

  it("ignores data it doesn't know: initialisation segments, other layouts, cut-off boxes", () => {
    const fixer = new LastFrameFixer();
    fixer.fix(piece([1500, 1500]));
    for (const data of [
      box("ftyp", new Uint8Array(4)),
      new Uint8Array(0),
      piece([1500, 300], 0x01000301),
      piece([1500, 300]).slice(0, 60),
    ]) {
      const before = data.slice();
      fixer.fix(data);
      expect(data).toEqual(before);
    }
  });
});
