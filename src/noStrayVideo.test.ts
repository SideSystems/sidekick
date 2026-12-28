import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/** The parts every player is made of: they choose between mpv and a `<video>`. */
const SHARED = [
  "features/multistream/MultiPlayer.tsx",
  "features/player/MediaView.tsx",
  "features/player/NativePlayer.tsx",
  "features/player/hlsEngine.ts",
  "features/player/hlsMedia.ts",
];
/** Small previews, still in a `<video>` on Linux too. */
const PREVIEWS = [
  "ChatLinks.tsx",
  "ChatVideo.tsx",
  "HoverPreview.tsx",
  "LivePreview.tsx",
  "MetroWelcome.tsx",
  "SidePicker.tsx",
  "SupporterCard.tsx",
  "TimelinePreview.tsx",
];

/** `source` without its comments, which may name a `<video>`. A URL's `//` is no comment. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

it("plays video only through the shared parts, which know the native player", () => {
  const src = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  const playing = files.filter((file) => /new Hls\(|<video\b/.test(code(readFileSync(src + file, "utf8"))));
  const previews = playing.filter((file) => PREVIEWS.includes(file.split("/").at(-1) ?? ""));
  expect(playing.filter((file) => !previews.includes(file)).sort()).toEqual(SHARED);
  expect(previews.map((file) => file.split("/").at(-1)).sort()).toEqual(PREVIEWS);
});
