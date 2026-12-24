import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const { security } = (
  JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
    app: { security: Record<"csp" | "devCsp", Record<string, string>> };
  }
).app;

describe.each(["csp", "devCsp"] as const)("%s", (policy) => {
  // Twitch serves every clip's mp4 from here (575 clips from 2016 to 2026, checked 2026-12-24). It plays in a <video>, not through
  // hls.js, so media-src has to allow it.
  it("lets Twitch clips play", () => {
    expect(security[policy]["media-src"]?.split(" ")).toContain("https://d1ndex63qxojbr.cloudfront.net");
  });
});
