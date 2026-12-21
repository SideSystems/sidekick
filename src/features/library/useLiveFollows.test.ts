import { describe, expect, it } from "vitest";
import type { LiveStream } from "@/kick/types";
import { isKnownOffline, kickSnapshot, type LiveSnapshot } from "./useLiveFollows";

describe("kickSnapshot", () => {
  it("matches Kick streams to follows by user id, so a channel renamed since it was followed still shows live", () => {
    const snap = kickSnapshot([{ slug: "oldname", userId: 7 }], [{ slug: "newname", userId: 7 } as LiveStream]);
    expect(snap.streams.has("oldname")).toBe(true);
    expect(snap.coveredKeys.has("oldname")).toBe(true);
  });
});

const follows = [
  { slug: "anna", userId: 1 },
  { slug: "bob", userId: 2 },
  { slug: "bob", userId: 2, platform: "twitch" as const },
];
const snapshot: LiveSnapshot = {
  streams: new Map([["bob", {} as LiveStream]]),
  coveredKeys: new Set(["anna", "bob", "twitch:bob"]),
};

describe("isKnownOffline", () => {
  it("is true for a followed channel the poll covered and did not find live", () => {
    expect(isKnownOffline(follows, snapshot, "Anna")).toBe(true);
  });

  it("is false for a live one, an unfollowed one, and one the poll has not covered yet", () => {
    expect(isKnownOffline(follows, snapshot, "bob")).toBe(false);
    expect(isKnownOffline(follows, snapshot, "stranger")).toBe(false);
    expect(isKnownOffline(follows, { streams: new Map(), coveredKeys: new Set() }, "anna")).toBe(false);
  });

  it("tells a Twitch channel apart from the Kick one of the same name, even with the same user id", () => {
    expect(isKnownOffline(follows, snapshot, "twitch:bob")).toBe(true);
  });
});
