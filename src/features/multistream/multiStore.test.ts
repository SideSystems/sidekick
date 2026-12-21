import { beforeEach, describe, expect, it, vi } from "vitest";

const stored: Record<string, unknown> = {};
vi.mock("@/lib/persist", () => ({
  readPersisted: vi.fn(async (key: string, schema: { parse(v: unknown): unknown }) =>
    key in stored ? schema.parse(stored[key]) : undefined,
  ),
  writePersisted: vi.fn(async (key: string, value: unknown) => void (stored[key] = value)),
}));
vi.mock("@/features/settings/settings", () => ({ useSettings: { getState: () => ({ volume: 0.5, quality: "auto" }) } }));

const { addStream, loadMulti, useMulti, setOverlay, startMulti, swapStreams } = await import("./multiStore");

describe("multistream with channel keys", () => {
  beforeEach(() => {
    useMulti.setState({ slugs: [], focus: null, target: null, volumes: {}, qualities: {}, overlays: {} });
  });

  it("loads a multistream saved with bare Kick slugs unchanged", async () => {
    stored.multistream = {
      slugs: ["xqc", "rivercat"],
      layout: "grid",
      focus: "xqc",
      audio: "focus",
      volumes: { xqc: 1 },
      muted: {},
      chat: "tabs",
      target: "xqc",
    };
    await loadMulti();
    expect(useMulti.getState().slugs).toEqual(["xqc", "rivercat"]);
  });

  it("holds a Kick and a Twitch channel of the same name side by side", () => {
    expect(addStream("xqc")).toBe(true);
    expect(addStream("twitch:xqc")).toBe(true);
    expect(addStream("twitch:bad-name")).toBe(false);
    expect(useMulti.getState().slugs).toEqual(["xqc", "twitch:xqc"]);
  });

  it("keeps per-stream settings of a Twitch tile through a save", () => {
    addStream("twitch:shroud");
    setOverlay("twitch:shroud", { hidden: true });
    expect((stored.multistream as { overlays: Record<string, { hidden: boolean }> }).overlays["twitch:shroud"]?.hidden).toBe(true);
    expect((stored.multistream as { volumes: Record<string, number> }).volumes["twitch:shroud"]).toBe(0.5);
  });
});

describe("reordering and starting a multistream", () => {
  beforeEach(() => {
    useMulti.setState({ slugs: [], focus: null, target: null, layout: "grid", volumes: {}, qualities: {}, overlays: {} });
  });

  it("starts a new multistream of the given channels, the first in focus", () => {
    addStream("xqc");
    startMulti(["rivercat", "nightowl", "rivercat"]);
    expect(useMulti.getState()).toMatchObject({ slugs: ["rivercat", "nightowl"], focus: "rivercat", target: "rivercat" });
  });

  it("swaps places, handing the focus over in focus layout", () => {
    startMulti(["a1", "b2", "c3"]);
    swapStreams("a1", "c3");
    expect(useMulti.getState()).toMatchObject({ slugs: ["c3", "b2", "a1"], focus: "a1" });
    useMulti.setState({ layout: "focus" });
    swapStreams("b2", "a1");
    expect(useMulti.getState()).toMatchObject({ slugs: ["c3", "a1", "b2"], focus: "b2", target: "b2" });
    swapStreams("b2", "nope");
    expect(useMulti.getState().slugs).toEqual(["c3", "a1", "b2"]);
  });
});
