import { invoke } from "@tauri-apps/api/core";
import { platform } from "@/lib/platform";

/**
 * How the app draws an emote picture on Linux. WebKitGTK never ends the decoder thread of an animated `<img>` (nor frees
 * its frames): a long busy chat piled up hundreds of threads and gigabytes, and stuttered. So an animated emote is never
 * an `<img>` there. The app turns it into one still picture of all its frames (src-tauri/src/emote_cache.rs), which the
 * page steps through itself.
 */
export type SpriteInfo =
  | { kind: "static" }
  | {
      kind: "animated";
      /** The still picture: frames left to right, then the next row. */
      sprite: string;
      /** One frame, in sprite pixels. */
      width: number;
      height: number;
      columns: number;
      /** How long each frame shows, in ms. */
      durations: number[];
    };

/** Whether emote pictures go through sprites here (Linux only: WebView2 frees its decoders). */
export const usesSprites = platform === "linux";

/** Answers kept for the session; a few thousand small objects at most, but bounded all the same. */
const MAX_KEPT = 5000;
const known = new Map<string, SpriteInfo | null>();
const pending = new Map<string, Promise<SpriteInfo | null>>();

/** The answer for this picture if already known: undefined while unknown, null when the app couldn't read it. */
export function knownSprite(url: string): SpriteInfo | null | undefined {
  return known.get(url);
}

export function loadSprite(url: string): Promise<SpriteInfo | null> {
  const done = known.get(url);
  if (done !== undefined) return Promise.resolve(done);
  let request = pending.get(url);
  if (!request) {
    request = invoke<SpriteInfo>("emote_sprite", { url })
      .catch(() => null)
      .then((info) => {
        pending.delete(url);
        if (known.size >= MAX_KEPT) known.clear();
        known.set(url, info);
        return info;
      });
    pending.set(url, request);
  }
  return request;
}
