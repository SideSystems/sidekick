import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: async () => undefined, writePersisted: async () => undefined }));

const { forgetSearch, rememberSearch, searchRank, useSearchHistory } = await import("./searchHistory");

const channel = (id: string) => ({ kind: "channel" as const, id, name: id, imageUrl: null });
const ids = () => useSearchHistory.getState().entries.map((e) => e.id);

beforeEach(() => useSearchHistory.setState({ entries: [] }));

describe("the search history", () => {
  it("puts the latest first and never lists one twice, Kick and Twitch apart", () => {
    for (const id of ["rivercat", "twitch:rivercat", "spajkk", "rivercat"]) rememberSearch(channel(id));
    expect(ids()).toEqual(["rivercat", "spajkk", "twitch:rivercat"]);
    forgetSearch(channel("spajkk"));
    expect(ids()).toEqual(["rivercat", "twitch:rivercat"]);
  });

  it("keeps the last eight", () => {
    for (let i = 0; i < 10; i++) rememberSearch(channel(`c${i}`));
    expect(ids()).toHaveLength(8);
    expect(ids()[0]).toBe("c9");
  });
});

it("ranks the exact name over one that begins with it, and live over offline", () => {
  const rank = (name: string, live: boolean) => searchRank([name], "Heddi", live);
  expect(rank("heddi", false)).toBeGreaterThan(rank("heddi2", true));
  expect(rank("heddi2", true)).toBeGreaterThan(rank("heddi3", false));
  expect(rank("heddi3", false)).toBeGreaterThan(rank("xheddi", true));
});
