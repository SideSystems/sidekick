/**
 * Keeps Chromium from throwing away video at the seams between the small pieces a live segment is appended in.
 *
 * hls.js can't know how long a piece's last frame lasts (the next one hasn't arrived) and guesses from the frame before it. While it
 * evens out timestamps that guess sometimes shrinks to a few milliseconds. Chromium takes a step longer than twice the last frame's
 * duration for a break in the stream and drops every frame up to the next keyframe: the picture stands still for up to 4 s (OBS's
 * default keyframe interval) while the sound plays on.
 */

/** How fast the learned frame duration follows the stream (share per piece). */
const LEARN = 0.1;
/** The sample table hls.js writes: duration, size, flags and composition offset for every frame. */
const TRUN_FLAGS = 0x000f01;
const TRUN_ENTRY_BYTES = 16;

/** Position of the contents of the box at `path` and their end, or null. */
function findBox(view: DataView, path: readonly string[]): { start: number; end: number } | null {
  let start = 0;
  let end = view.byteLength;
  for (const name of path) {
    let at = start;
    let found = false;
    while (at + 8 <= end) {
      const size = view.getUint32(at);
      if (size < 8 || at + size > end) return null;
      if (String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(at + i))) === name) {
        start = at + 8;
        end = at + size;
        found = true;
        break;
      }
      at += size;
    }
    if (!found) return null;
  }
  return { start, end };
}

export class LastFrameFixer {
  /** Usual frame duration of this stream, in the track's own units. */
  private usual: number | null = null;

  /** `data`: a video piece (moof + mdat) about to be appended; its last frame's duration is raised in place if it is too short. */
  fix(data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // An initialisation segment: another quality may follow, with another frame rate.
    if (findBox(view, ["moov"])) this.usual = null;
    const trun = findBox(view, ["moof", "traf", "trun"]);
    if (!trun || trun.end - trun.start < 12 || (view.getUint32(trun.start) & 0xffffff) !== TRUN_FLAGS) return;
    const frames = view.getUint32(trun.start + 4);
    const first = trun.start + 12;
    if (frames === 0 || first + frames * TRUN_ENTRY_BYTES > trun.end) return;

    const lastAt = first + (frames - 1) * TRUN_ENTRY_BYTES;
    if (frames > 1) {
      let sum = 0;
      for (let at = first; at < lastAt; at += TRUN_ENTRY_BYTES) sum += view.getUint32(at);
      const mean = sum / (frames - 1);
      this.usual = this.usual === null ? mean : this.usual + (mean - this.usual) * LEARN;
    }
    if (this.usual !== null && view.getUint32(lastAt) < this.usual) view.setUint32(lastAt, Math.round(this.usual));
  }
}
