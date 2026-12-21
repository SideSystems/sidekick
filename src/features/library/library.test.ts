import { describe, expect, it } from "vitest";
import { allFollows, followKeyOf, LibrarySchema } from "./library";

const kick = (slug: string) => ({ slug, userId: 1, name: slug, avatarUrl: null, addedAt: 1 });
const twitch = (slug: string, addedAt = 1) => ({ ...kick(slug), platform: "twitch" as const, addedAt });

describe("library with platforms", () => {
  it("reads a library saved before Twitch unchanged", () => {
    const old = { follows: [kick("xqc")], recents: [], source: "kick", localFollows: [kick("rivercat")] };
    const lib = LibrarySchema.parse(old);
    expect(lib.follows).toEqual(old.follows);
    expect(lib.localFollows).toEqual(old.localFollows);
    expect(lib.twitchManual).toEqual([]);
    expect(lib.twitchSynced).toEqual([]);
    expect(allFollows(lib).map(followKeyOf)).toEqual(["xqc"]);
  });

  it("shows a Twitch channel that is both manual and synced once", () => {
    const lib = LibrarySchema.parse({ follows: [], recents: [], twitchManual: [twitch("shroud", 5)], twitchSynced: [twitch("shroud", 9)] });
    expect(allFollows(lib).map(followKeyOf)).toEqual(["twitch:shroud"]);
  });

  it("keeps Kick and Twitch channels of the same name apart, whatever the Kick source", () => {
    const lib = LibrarySchema.parse({ follows: [kick("xqc")], recents: [], source: "kick", twitchSynced: [twitch("xqc")] });
    expect(allFollows(lib).map(followKeyOf)).toEqual(["xqc", "twitch:xqc"]);
  });
});
