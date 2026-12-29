import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOOK } from "./looks";
import { findSupporter, refreshSupporters, setSupporters, SupportersSchema, useSupportersStore } from "./supporters";

const call = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", () => ({ call }));
const write = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/lib/persist", () => ({ writePersisted: write, readPersisted: vi.fn(), followPersisted: vi.fn() }));

const row = (extra?: object) => ({
  kickUserId: 42,
  twitchLogin: null,
  tier: 2,
  past: false,
  look: { ...DEFAULT_LOOK, palette: "ocean" },
  accent: true,
  since: "2026-03-14",
  number: null,
  days: 200,
  ...extra,
});
const find = (platform: "kick" | "twitch", id: number | null, login: string | null) =>
  findSupporter(useSupportersStore.getState(), platform, id, login);

beforeEach(() => {
  setSupporters([]);
  write.mockClear();
});

describe("the list from the server", () => {
  it("drops a broken entry and keeps the others", () => {
    const list = SupportersSchema.parse([row(), { kickUserId: "x" }, null, row({ kickUserId: 43, tier: 9 }), row({ kickUserId: 44 })]);
    expect(list.map((s) => s.kickUserId)).toEqual([42, 44]);
  });

  it("wears the default for a piece this version does not know", () => {
    const [supporter] = SupportersSchema.parse([row({ look: { ...DEFAULT_LOOK, frame: "from-the-future", palette: "lava" } })]);
    expect(supporter?.look).toEqual({ ...DEFAULT_LOOK, palette: "lava" });
  });

  it("reads back what it saved", () => {
    const list = SupportersSchema.parse([row({ past: true, look: null, days: null })]);
    expect(SupportersSchema.parse(JSON.parse(JSON.stringify(list)))).toEqual(list);
  });
});

describe("finding a chatter", () => {
  it("goes by Kick id, so a new name still finds the person and a stranger with the old name does not", () => {
    setSupporters(SupportersSchema.parse([row()]));
    expect(find("kick", 42, "brand_new_name")?.kickUserId).toBe(42);
    expect(find("kick", 7, "nightowl")).toBeNull();
  });

  it("goes by login on Twitch, in any letter case, and never mixes the platforms", () => {
    setSupporters(SupportersSchema.parse([row({ twitchLogin: "nightowl" })]));
    expect(find("twitch", null, "NightOwl")?.kickUserId).toBe(42);
    expect(find("twitch", 42, "someone")).toBeNull();
    expect(find("kick", null, "nightowl")).toBeNull();
  });
});

describe("refreshing", () => {
  it("keeps the list when the server fails", async () => {
    setSupporters(SupportersSchema.parse([row()]));
    call.mockRejectedValueOnce(new Error("offline"));
    await expect(refreshSupporters()).rejects.toThrow("offline");
    expect(find("kick", 42, null)).not.toBeNull();
  });

  it("does not take an answer that is no list for an empty one", async () => {
    setSupporters(SupportersSchema.parse([row()]));
    call.mockResolvedValueOnce({ error: "maintenance" });
    await expect(refreshSupporters()).rejects.toThrow();
    expect(find("kick", 42, null)).not.toBeNull();
  });

  it("saves and redraws only a list that changed", async () => {
    call.mockResolvedValue([row()]);
    await refreshSupporters();
    const { byKickId } = useSupportersStore.getState();
    await refreshSupporters();
    expect(useSupportersStore.getState().byKickId).toBe(byKickId);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
