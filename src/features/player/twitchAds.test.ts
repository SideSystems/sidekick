import { describe, expect, it } from "vitest";
import { hasStitchedAd } from "./twitchAds";

describe("hasStitchedAd", () => {
  it("is true while the playlist carries a Twitch stitched ad", () => {
    expect(hasStitchedAd({ a: { class: "timestamp" }, b: { class: "twitch-stitched-ad" } })).toBe(true);
  });

  it("is false for a normal live playlist or none", () => {
    expect(hasStitchedAd({ a: { class: "timestamp" }, b: { class: "twitch-session" } })).toBe(false);
    expect(hasStitchedAd({ a: undefined })).toBe(false);
    expect(hasStitchedAd(undefined)).toBe(false);
  });
});
