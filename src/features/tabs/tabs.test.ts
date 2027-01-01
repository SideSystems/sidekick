import { beforeEach, describe, expect, it, vi } from "vitest";

// No DOM in these tests: the address is a plain object, and the player and the router are stand-ins.
const address = vi.hoisted(() => {
  const location = { hash: "#/c/rivercat" };
  (globalThis as { window?: unknown }).window = { location };
  return location;
});
const player = vi.hoisted(() => ({ dock: { slug: null as string | null, slot: null, kept: [] as string[] }, close: 0 }));
vi.mock("@/features/player/miniPlayer", () => ({
  closeMiniPlayer: () => {
    player.close++;
    player.dock.slug = null;
  },
  keepFrontPlayer: () => {
    if (!player.dock.slug) return false;
    player.dock.kept = [player.dock.slug, ...player.dock.kept];
    player.dock.slug = null;
    return true;
  },
  keepPlayersWhere: (keep: (slug: string) => boolean) => (player.dock.kept = player.dock.kept.filter(keep)),
  setLeavingForPanel: () => undefined,
  usePlayerDock: { getState: () => player.dock },
}));
// The strip going away waits for a view transition, as in the app: the change runs when a test lets it.
const transition = vi.hoisted(() => ({ hold: false, change: () => undefined as void }));
vi.mock("@/features/multistream/viewTransition", () => ({
  withViewTransition: (change: () => void) => (transition.hold ? void (transition.change = change) : change()),
}));
const disk = vi.hoisted(() => ({ panels: undefined as unknown }));
vi.mock("@/lib/persist", () => ({
  readPersisted: async (_key: string, schema: { safeParse: (raw: unknown) => { data?: unknown } }) => schema.safeParse(disk.panels).data,
  writePersisted: async (_key: string, value: unknown) => void (disk.panels = value),
}));
vi.mock("wouter/use-hash-location", () => ({ navigate: (path: string) => (address.hash = `#${path}`) }));

const { closeTab, followLocation, openInTab, switchTab, useTabs } = await import("./tabs");

const paths = () => useTabs.getState().tabs.map((t) => t.path);
const activePath = () => useTabs.getState().tabs.find((t) => t.id === useTabs.getState().active)?.path;

beforeEach(() => {
  Object.assign(player, { dock: { slug: null, slot: null, kept: [] }, close: 0 });
  address.hash = "#/c/rivercat";
  useTabs.setState({ tabs: [{ id: 1, path: "/c/rivercat", opener: null }], active: 1, flash: null });
});

describe("panels", () => {
  it("opens new panels behind the current one, those from the same panel in the order they were opened", () => {
    openInTab("/c/spajkk");
    openInTab("/c/haiset");
    expect(paths()).toEqual(["/c/rivercat", "/c/spajkk", "/c/haiset"]);
    expect(activePath()).toBe("/c/rivercat");
  });

  it("does not open a page twice", () => {
    openInTab("/c/spajkk");
    openInTab("/c/spajkk");
    openInTab("/c/rivercat");
    expect(paths()).toEqual(["/c/rivercat", "/c/spajkk"]);
  });

  it("follows the address in the panel in front", () => {
    openInTab("/reels");
    followLocation("/c/restt");
    expect(paths()).toEqual(["/c/restt", "/reels"]);
  });

  it("brings up the right neighbour when the panel in front closes, and keeps the last one", () => {
    openInTab("/c/spajkk");
    openInTab("/reels");
    switchTab(useTabs.getState().tabs[1]!.id);
    expect(address.hash).toBe("#/c/spajkk");
    closeTab(useTabs.getState().active);
    expect(activePath()).toBe("/reels");
    expect(address.hash).toBe("#/reels");
    closeTab(useTabs.getState().tabs[0]!.id);
    closeTab(useTabs.getState().active);
    expect(paths()).toEqual(["/reels"]);
  });

  it("keeps the stream of a channel panel left behind, and stops it when that panel closes", () => {
    openInTab("/reels");
    // The mini player shows rivercat while its panel goes behind: kept.
    player.dock.slug = "rivercat";
    switchTab(useTabs.getState().tabs[1]!.id);
    followLocation("/reels");
    expect([player.dock.kept, player.close]).toEqual([["rivercat"], 0]);
    // Back in front (the page docks it), then closed: the page left keeps it for a moment, the switch lets it go.
    switchTab(useTabs.getState().tabs[0]!.id);
    player.dock.kept = [];
    followLocation("/c/rivercat");
    player.dock.kept = ["rivercat"];
    closeTab(useTabs.getState().active);
    followLocation("/reels");
    expect(player.dock.kept).toEqual([]);
  });

  it("stops the stream of a closed panel though the strip goes away only after the switch", () => {
    openInTab("/c/spajkk");
    switchTab(useTabs.getState().tabs[1]!.id);
    followLocation("/c/spajkk");
    transition.hold = true;
    closeTab(useTabs.getState().active);
    // The page left keeps its player while the panel is still in the list.
    player.dock.kept = ["spajkk"];
    followLocation("/c/rivercat");
    transition.hold = false;
    transition.change();
    expect([paths(), player.dock.kept]).toEqual([["/c/rivercat"], []]);
  });

  it("stops a stream nobody keeps a panel for", () => {
    openInTab("/reels");
    player.dock.slug = "spajkk";
    switchTab(useTabs.getState().tabs[1]!.id);
    followLocation("/reels");
    expect([player.dock.kept, player.close]).toEqual([[], 1]);
  });

  it("moves a panel to another's place", async () => {
    const { moveTab } = await import("./tabs");
    openInTab("/c/spajkk");
    openInTab("/reels");
    const [first, , last] = useTabs.getState().tabs;
    moveTab(first!.id, last!.id);
    expect(paths()).toEqual(["/c/spajkk", "/reels", "/c/rivercat"]);
  });
});

describe("panels across restarts", () => {
  /** A fresh run of the app, at home, with what the last one left on the disk. */
  const start = async () => {
    vi.resetModules();
    address.hash = "";
    const run = await import("./tabs");
    await run.restoreTabs();
    return run;
  };
  const shown = (run: typeof import("./tabs")) => {
    const { tabs, active } = run.useTabs.getState();
    return { paths: tabs.map((t) => t.path), front: tabs.find((t) => t.id === active)?.path };
  };

  beforeEach(() => (disk.panels = undefined));

  it("brings back the panels in their order, with the same one in front", async () => {
    const before = await start();
    before.followLocation("/c/rivercat");
    before.openInTab("/c/spajkk");
    before.openInTab("/t/haiset");
    before.switchTab(before.useTabs.getState().tabs[1]!.id);
    const after = await start();
    expect(shown(after)).toEqual({ paths: ["/c/rivercat", "/c/spajkk", "/t/haiset"], front: "/c/spajkk" });
    expect(address.hash).toBe("#/c/spajkk");
    after.openInTab("/reels");
    expect(new Set(after.useTabs.getState().tabs.map((t) => t.id)).size).toBe(4);
  });

  it("forgets closed panels, and opens at home after a run that ended with one", async () => {
    const before = await start();
    before.openInTab("/c/spajkk");
    before.openInTab("/reels");
    before.closeTab(before.useTabs.getState().active);
    expect(disk.panels).toEqual({ paths: ["/c/spajkk", "/reels"], active: 0 });
    before.closeTab(before.useTabs.getState().active);
    expect(disk.panels).toBeNull();
    expect(shown(await start())).toEqual({ paths: ["/"], front: "/" });
  });

  it("starts at home when what was saved makes no sense", async () => {
    disk.panels = { paths: ["https://example.com", 5], active: 0 };
    expect(shown(await start())).toEqual({ paths: ["/"], front: "/" });
    disk.panels = { paths: ["/", "/c/%"], active: 0 };
    expect(shown(await start())).toEqual({ paths: ["/"], front: "/" });
    disk.panels = { paths: ["/reels", "/browse"], active: 9 };
    expect(shown(await start())).toEqual({ paths: ["/reels", "/browse"], front: "/reels" });
  });
});
