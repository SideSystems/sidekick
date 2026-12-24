import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendToPlayer } from "./nativePlayerHandle";
import {
  clipUnderHole,
  holeClipPath,
  HoleRegistry,
  type HoleLevel,
  intersect,
  nativeRect,
  openVideoHole,
  restackVideoHole,
  shownHoles,
  subtractRect,
  syncVideoHole,
  type HoleShape,
  type Rect,
} from "./videoHole";

vi.mock("./nativePlayerHandle", () => ({ sendToPlayer: vi.fn(() => Promise.resolve()) }));

const shape = (rect: Rect, radius: number, clip: Rect = rect): HoleShape => ({ rect, radius, clip });

describe("video hole", () => {
  it("builds an evenodd path with a rounded hole", () => {
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 100, y: 50, w: 640, h: 360 }, 12)])).toBe(
      'path(evenodd, "M0 0H1000V800H0Z M112 50H728A12 12 0 0 1 740 62V398A12 12 0 0 1 728 410H112A12 12 0 0 1 100 398V62A12 12 0 0 1 112 50Z")',
    );
  });

  it("zero-size rect yields no hole", () => {
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 100, y: 50, w: 0, h: 360 }, 12)])).toBe("none");
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 100, y: 50, w: 640, h: 0 }, 12)])).toBe("none");
  });

  it("cuts a square hole without a radius and clamps a radius larger than half the short side", () => {
    expect(holeClipPath({ w: 100, h: 100 }, [shape({ x: 10, y: 10, w: 20, h: 10 }, 0)])).toBe(
      'path(evenodd, "M0 0H100V100H0Z M10 10H30V20H10Z")',
    );
    expect(holeClipPath({ w: 100, h: 100 }, [shape({ x: 10, y: 10, w: 20, h: 10 }, 50)])).toBe(
      'path(evenodd, "M0 0H100V100H0Z M15 10H25A5 5 0 0 1 30 15V15A5 5 0 0 1 25 20H15A5 5 0 0 1 10 15V15A5 5 0 0 1 15 10Z")',
    );
  });

  it("draws in the coordinates of a layer that does not start at the viewport's corner", () => {
    // A layer at (200, 30): the whole viewport stays painted, the hole lands where the player is on screen.
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 300, y: 130, w: 100, h: 50 }, 0)], { x: 200, y: 30 })).toBe(
      'path(evenodd, "M-200 -30H800V770H-200Z M100 100H200V150H100Z")',
    );
  });

  it("cuts the hole to the part on screen, square where a scroll container cuts it", () => {
    const column = { x: 0, y: 80, w: 1000, h: 720 };
    // Scrolled up by 30 px under a column starting at y 80: the top edge is cut (square corners), the bottom keeps its rounding.
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 100, y: 50, w: 640, h: 360 }, 12, column)], { x: 0, y: 0 })).toBe(
      'path(evenodd, "M0 0H1000V800H0Z M100 80H740V398A12 12 0 0 1 728 410H112A12 12 0 0 1 100 398Z")',
    );
    // Scrolled wholly out of the column: no hole at all.
    expect(holeClipPath({ w: 1000, h: 800 }, [shape({ x: 100, y: -400, w: 640, h: 360 }, 12, column)], { x: 0, y: 0 })).toBe("none");
  });

  it("sends the whole rect and the part on screen, scaled by the webview zoom", () => {
    const viewport = { x: 0, y: 0, w: 1000, h: 800 };
    expect(nativeRect({ x: 100, y: 50, w: 640, h: 360 }, 12, viewport, 1.25)).toEqual({
      x: 125,
      y: 62.5,
      w: 800,
      h: 450,
      radius: 15,
      visible: true,
      clip: { x: 125, y: 62.5, w: 800, h: 450 },
    });
    expect(nativeRect({ x: 100, y: 50, w: 0, h: 360 }, 12, viewport, 1).visible).toBe(false);
    // Parked off screen while the player moves between the channel page and the mini player.
    expect(nativeRect({ x: -10000, y: 0, w: 400, h: 225 }, 0, viewport, 1).visible).toBe(false);
    expect(nativeRect({ x: 0, y: 900, w: 400, h: 225 }, 0, viewport, 1).visible).toBe(false);
    // Scrolled partly under the top of the page's column (y 80): the picture keeps its size, the part above is cut off.
    const column = intersect(viewport, { x: 0, y: 80, w: 1000, h: 720 });
    expect(nativeRect({ x: 100, y: 20, w: 640, h: 360 }, 16, column, 1)).toEqual({
      x: 100,
      y: 20,
      w: 640,
      h: 360,
      radius: 16,
      visible: true,
      clip: { x: 100, y: 80, w: 640, h: 300 },
    });
    // Scrolled wholly under it: hidden.
    expect(nativeRect({ x: 100, y: -300, w: 640, h: 360 }, 16, column, 1).visible).toBe(false);
  });
});

const area = (rects: Rect[]) => rects.reduce((sum, r) => sum + r.w * r.h, 0);
const overlap = (a: Rect, b: Rect) => area([intersect(a, b)]);

describe("subtractRect", () => {
  it("leaves parts that overlap neither each other nor what was cut", () => {
    const b = { x: 50, y: 50, w: 100, h: 100 };
    const parts = subtractRect({ x: 0, y: 0, w: 100, h: 100 }, b);
    expect(area(parts)).toBe(7500);
    parts.forEach((part, i) => {
      expect(overlap(part, b)).toBe(0);
      for (const other of parts.slice(i + 1)) expect(overlap(part, other)).toBe(0);
    });
  });

  it("cuts a hole in the middle", () => {
    const parts = subtractRect({ x: 0, y: 0, w: 100, h: 100 }, { x: 40, y: 40, w: 20, h: 20 });
    expect(parts).toHaveLength(4);
    expect(area(parts)).toBe(9600);
  });

  it("leaves nothing of a covered rect, and all of one apart", () => {
    const a = { x: 10, y: 10, w: 20, h: 20 };
    expect(subtractRect(a, { x: 0, y: 0, w: 100, h: 100 })).toEqual([]);
    expect(subtractRect(a, { x: 50, y: 10, w: 20, h: 20 })).toEqual([a]);
    // Only touching.
    expect(subtractRect(a, { x: 30, y: 10, w: 20, h: 20 })).toEqual([a]);
  });
});

describe("several holes in one path", () => {
  const viewport = { w: 1000, h: 800 };
  const inner = (path: string) => path.match(/M[^Z]*Z/g)!.slice(1);

  it("cuts two holes apart", () => {
    const path = holeClipPath(viewport, [shape({ x: 0, y: 0, w: 100, h: 50 }, 0), shape({ x: 300, y: 200, w: 100, h: 50 }, 0)]);
    expect(path).toBe('path(evenodd, "M0 0H1000V800H0Z M0 0H100V50H0Z M300 200H400V250H300Z")');
  });

  it("leaves out an empty one", () => {
    const one = shape({ x: 300, y: 200, w: 100, h: 50 }, 12);
    expect(holeClipPath(viewport, [shape({ x: 0, y: 0, w: 0, h: 0 }, 0), one])).toBe(holeClipPath(viewport, [one]));
  });

  it("covers no point twice where they overlap", () => {
    const lower = { x: 100, y: 100, w: 400, h: 300 };
    const upper = { x: 400, y: 300, w: 200, h: 200 };
    const boxes = inner(holeClipPath(viewport, [shape(lower, 0), shape(upper, 0)])).map((sub) => {
      const [x, y, right, bottom] = sub.match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number];
      return { x, y, w: right - x, h: bottom - y };
    });
    expect(area(boxes)).toBe(area([lower, upper]) - overlap(lower, upper));
    boxes.forEach((box, i) => {
      for (const other of boxes.slice(i + 1)) expect(overlap(box, other)).toBe(0);
    });
  });

  it("is one hole where the upper one covers the lower", () => {
    const upper = shape({ x: 100, y: 100, w: 800, h: 600 }, 16);
    expect(inner(holeClipPath(viewport, [shape({ x: 300, y: 200, w: 200, h: 100 }, 12), upper]))).toHaveLength(1);
  });

  it("rounds the upper hole only where no lower video lies behind its corner", () => {
    const upper = shape({ x: 400, y: 300, w: 200, h: 200 }, 12);
    // Wholly over the lower one: its video shows in the corners, which the backend leaves see-through in the upper picture.
    const over = inner(holeClipPath(viewport, [shape({ x: 0, y: 0, w: 1000, h: 800 }, 0), upper]));
    expect(over.at(-1)).toBe("M400 300H600V500H400Z");
    // Only its top left corner is over it.
    const half = inner(holeClipPath(viewport, [shape({ x: 100, y: 100, w: 400, h: 300 }, 16), upper]));
    expect(half.at(-1)).toBe("M400 300H588A12 12 0 0 1 600 312V488A12 12 0 0 1 588 500H412A12 12 0 0 1 400 488Z");
    // The lower hole keeps its own rounding where nothing cuts it.
    expect(half[0]).toBe("M116 100H484A16 16 0 0 1 500 116V300H100V116A16 16 0 0 1 116 100Z");
  });
});

describe("corners and edges off by a rounding error", () => {
  const viewport = { w: 1000, h: 800 };
  const inner = (path: string) => path.match(/M[^Z]*Z/g)!.slice(1);
  /** What fractional zoom adds to an edge. */
  const E = 1e-10;

  it("still rounds a corner the clip only seems to cut", () => {
    const rect = { x: 100, y: 50, w: 640, h: 360 };
    const clip = { x: 100 + E, y: 50 + E, w: 640 - 2 * E, h: 360 - 2 * E };
    expect(holeClipPath(viewport, [shape(rect, 12, clip)])).toBe(holeClipPath(viewport, [shape(rect, 12)]));
  });

  it("leaves no slivers beside a hole that covers the edge of another", () => {
    const a = { x: 10, y: 10, w: 100, h: 50 };
    expect(subtractRect(a, { x: 10 + E, y: 10 + E, w: 100 - 2 * E, h: 50 - 2 * E })).toEqual([]);
    expect(subtractRect(a, { x: 10 + E, y: 30, w: 100, h: 100 })).toEqual([{ x: 10, y: 10, w: 100, h: 20 }]);
    // Barely touching.
    expect(subtractRect(a, { x: 110 - E, y: 0, w: 50, h: 100 })).toEqual([a]);
  });

  it("shows the lower video in the upper one's corners when both end at the same edge", () => {
    const lower = shape({ x: 0, y: 0, w: 500, h: 400 }, 0);
    const upper = shape({ x: 300, y: 300, w: 200 + E, h: 100 + E }, 12);
    expect(inner(holeClipPath(viewport, [lower, upper])).at(-1)).toBe("M300 300H500V400H300Z");
  });
});

describe("a part thinner than the hole's rounding", () => {
  const viewport = { w: 1000, h: 800 };
  const rect = { x: 100, y: 100, w: 400, h: 300 };
  const part = (clip: Rect) => holeClipPath(viewport, [shape(rect, 10, clip)]).replace('path(evenodd, "M0 0H1000V800H0Z ', "");

  // At 4 px from the edge a circle of 10 px radius is 2 px from the other one: 10 - sqrt(10² - 6²).
  it("keeps the arc of the whole hole along the top and the bottom", () => {
    expect(part({ x: 100, y: 100, w: 400, h: 4 })).toBe('M110 100H490A10 10 0 0 1 498 104H102A10 10 0 0 1 110 100Z")');
    expect(part({ x: 100, y: 396, w: 400, h: 4 })).toBe('M490 400H110A10 10 0 0 1 102 396H498A10 10 0 0 1 490 400Z")');
  });

  it("keeps it along the sides", () => {
    expect(part({ x: 100, y: 100, w: 4, h: 300 })).toBe('M104 102V398A10 10 0 0 1 100 390V110A10 10 0 0 1 104 102Z")');
    expect(part({ x: 496, y: 100, w: 4, h: 300 })).toBe('M500 110V390A10 10 0 0 1 496 398V102A10 10 0 0 1 500 110Z")');
  });

  it("cuts a corner where the edge falls within its arc", () => {
    expect(part({ x: 100, y: 104, w: 400, h: 296 })).toMatch(/^M102 104H498A10 10 0 0 1 500 110V/);
  });

  it("is no hole where it lies wholly outside the arc", () => {
    expect(holeClipPath(viewport, [shape(rect, 10, { x: 100, y: 100, w: 2, h: 2 })])).toBe("none");
  });
});

describe("HoleRegistry", () => {
  it("closes one of two and keeps the other", () => {
    const holes = new HoleRegistry<string>();
    holes.open(1, 0, "page");
    holes.open(2, 1, "mini");
    holes.close(1);
    expect(holes.size).toBe(1);
    expect(holes.bottomFirst()).toEqual([{ player: 2, z: 1, element: "mini" }]);
  });

  it("puts the floating hole last, whichever opened first", () => {
    const holes = new HoleRegistry<string>();
    holes.open(1, 1, "mini");
    holes.open(2, 0, "page");
    expect(holes.bottomFirst().map((h) => h.element)).toEqual(["page", "mini"]);
    // The players change places.
    holes.open(1, 0, "mini");
    holes.open(2, 1, "page");
    expect(holes.bottomFirst().map((h) => h.element)).toEqual(["mini", "page"]);
  });

  it("puts an overlay's hole over the floating one", () => {
    const holes = new HoleRegistry<string>();
    holes.open(1, 2, "clip");
    holes.open(2, 0, "page");
    holes.open(3, 1, "mini");
    expect(holes.bottomFirst().map((h) => h.element)).toEqual(["page", "mini", "clip"]);
  });

  it("does not close a player's new hole for the old one", () => {
    const holes = new HoleRegistry<string>();
    holes.open(1, 0, "old");
    holes.open(1, 1, "new");
    expect(holes.close(1, "old")).toBe(false);
    expect(holes.bottomFirst()).toEqual([{ player: 1, z: 1, element: "new" }]);
    expect(holes.close(1, "new")).toBe(true);
    expect(holes.size).toBe(0);
  });
});

/** An element as far as the module looks at one. */
class FakeElement {
  style = { clipPath: "" };
  isConnected = true;
  clientLeft = 0;
  clientTop = 0;
  radius = "0px";
  position = "static";

  constructor(
    public box: Rect,
    public parentElement: FakeElement | null = null,
  ) {}

  contains(other: unknown): boolean {
    for (let node = other as FakeElement | null; node; node = node.parentElement) if (node === this) return true;
    return false;
  }

  getBoundingClientRect() {
    const { x, y, w, h } = this.box;
    return { left: x, top: y, width: w, height: h };
  }
}

describe("open holes", () => {
  const html = { dataset: {} as Record<string, string> };
  const page = { x: 100, y: 100, w: 640, h: 360 };
  const corner = { x: 700, y: 400, w: 240, h: 136 };
  let doc: { documentElement: typeof html; body: FakeElement; fullscreenElement: FakeElement | null };
  let ground: FakeElement;
  let releaseGround: () => void;
  const closers: Array<() => void> = [];

  const element = (box: Rect, parent = doc.body) => new FakeElement({ ...box }, parent);
  const open = (el: FakeElement, player: number, z: HoleLevel) => {
    const close = openVideoHole(el as unknown as HTMLElement, { player, radius: 0, z });
    closers.push(close);
    return close;
  };
  /** The rects sent since the last call: [player, z, x] of a visible one, [player, "hidden"]. */
  const sent = () => {
    const calls = vi.mocked(sendToPlayer).mock.calls.map(([player, command, args]) => {
      expect(command).toBe("set_rect");
      const rect = args!.rect as Rect & { visible: boolean; z: number };
      return rect.visible ? [player, rect.z, rect.x] : [player, "hidden"];
    });
    vi.mocked(sendToPlayer).mockClear();
    return calls;
  };

  beforeEach(() => {
    const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    doc = { documentElement: html, body: new FakeElement({ x: 0, y: 0, w: 1000, h: 800 }), fullscreenElement: null, ...events };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { innerWidth: 1000, innerHeight: 800, ...events });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("getComputedStyle", (el: FakeElement) => ({
      overflowX: "visible",
      overflowY: "visible",
      position: el.position,
      borderTopLeftRadius: el.radius,
    }));
    ground = element({ x: 0, y: 0, w: 1000, h: 800 });
    releaseGround = clipUnderHole(ground as unknown as HTMLElement);
    vi.mocked(sendToPlayer).mockClear();
  });

  afterEach(() => {
    for (const close of closers.splice(0)) close();
    releaseGround();
    vi.unstubAllGlobals();
  });

  it("an overlay's ground is cut for the overlay's own player only, the app under it for that one too", () => {
    const app = element({ x: 0, y: 0, w: 1000, h: 800 });
    const dim = element({ x: 0, y: 0, w: 1000, h: 800 });
    const release = [clipUnderHole(app as unknown as HTMLElement), clipUnderHole(dim as unknown as HTMLElement, 2)];
    open(element(page, app), 1, 0);
    // The stream under the clip is dimmed like the rest of the page.
    expect([app.style.clipPath, dim.style.clipPath]).toEqual(["", ""]);
    const clip = { x: 50, y: 50, w: 900, h: 506 };
    open(element(clip), 2, 2);
    const cut = holeClipPath({ w: 1000, h: 800 }, [shape(clip, 0)]);
    expect([app.style.clipPath, dim.style.clipPath]).toEqual([cut, cut]);
    for (const undo of release) undo();
  });

  it("tells where the open holes are, the floating one last", () => {
    open(element(corner), 1, 1);
    const close = open(element(page), 2, 0);
    open(element({ x: -10_000, y: 0, w: 400, h: 225 }), 3, 0);
    expect(shownHoles().map((hole) => hole.rect)).toEqual([page, corner]);
    close();
    expect(shownHoles().map((hole) => hole.rect)).toEqual([corner]);
  });

  it("goes from the page to the mini player and back with one message for each place", () => {
    const player = element(page);
    open(player, 1, 0);
    expect(sent()).toEqual([[1, 0, 100]]);
    // Parked off screen, then floating.
    player.box.x = -10000;
    syncVideoHole();
    expect(sent()).toEqual([[1, "hidden"]]);
    restackVideoHole(1, 1);
    expect(sent()).toEqual([]);
    player.box.x = 700;
    syncVideoHole();
    expect(sent()).toEqual([[1, 1, 700]]);
    // Back: the page takes the node before the player hears it is not the mini player any more.
    player.box.x = 100;
    syncVideoHole();
    expect(sent()).toEqual([[1, 1, 100]]);
    restackVideoHole(1, 0);
    expect(sent()).toEqual([]);
    expect(html.dataset.videoHole).toBe("");
    // Another hole opens: now the order counts.
    open(element(corner), 2, 1);
    expect(sent()).toEqual([
      [1, 0, 100],
      [2, 1, 700],
    ]);
  });

  it("closing one hides that player only; the page is itself again with the last", () => {
    const closePage = open(element(page), 1, 0);
    const alone = ground.style.clipPath;
    const closeMini = open(element(corner), 2, 1);
    expect(ground.style.clipPath).not.toBe(alone);
    sent();
    closeMini();
    expect(sent()).toEqual([[2, "hidden"]]);
    expect(ground.style.clipPath).toBe(alone);
    expect(html.dataset.videoHole).toBe("");
    closePage();
    expect(sent()).toEqual([[1, "hidden"]]);
    expect(ground.style.clipPath).toBe("");
    expect("videoHole" in html.dataset).toBe(false);
  });

  it("a late close of a player's old hole leaves its new one", () => {
    const closeOld = open(element(page), 1, 0);
    open(element(corner), 1, 1);
    sent();
    closeOld();
    expect(sent()).toEqual([]);
    expect(html.dataset.videoHole).toBe("");
    expect(ground.style.clipPath).not.toBe("");
  });

  it("cuts the page player's box around the floating picture and gives it its style back", () => {
    const player = element(page);
    player.style.clipPath = "inset(1px)";
    const mini = element(corner);
    open(player, 1, 0);
    expect(player.style.clipPath).toBe("inset(1px)");
    const closeMini = open(mini, 2, 1);
    // In the box's own coordinates.
    expect(player.style.clipPath).toBe('path(evenodd, "M-100 -100H900V700H-100Z M600 300H840V436H600Z")');
    expect(mini.style.clipPath).toBe("");
    // Dragged off it, and back.
    mini.box.x = 750;
    syncVideoHole();
    expect(player.style.clipPath).toBe("inset(1px)");
    mini.box.x = 700;
    syncVideoHole();
    expect(player.style.clipPath).not.toBe("inset(1px)");
    closeMini();
    expect(player.style.clipPath).toBe("inset(1px)");
  });

  it("gives the page player's box its style back when that closes or is replaced first", () => {
    const player = element(page);
    const replacement = element(page);
    open(element(corner), 2, 1);
    open(player, 1, 0);
    expect(player.style.clipPath).not.toBe("");
    const closeReplacement = open(replacement, 1, 0);
    expect(player.style.clipPath).toBe("");
    expect(replacement.style.clipPath).not.toBe("");
    closeReplacement();
    expect(replacement.style.clipPath).toBe("");
  });

  it("hides the floating picture under a fullscreen page player", () => {
    const player = element(page);
    open(player, 1, 0);
    open(element(corner), 2, 1);
    sent();
    doc.fullscreenElement = player;
    syncVideoHole();
    expect(sent()).toEqual([[2, "hidden"]]);
    expect(player.style.clipPath).toBe("");
    doc.fullscreenElement = null;
    syncVideoHole();
    expect(sent()).toEqual([[2, 1, 700]]);
  });
});
