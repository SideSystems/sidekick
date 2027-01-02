import { describe, expect, it } from "vitest";
import SAMPLE from "../../../../server/testing/layout-sample.json";
import { blockProblem, clipIdOf, isDiscordInvite, platformHost, safeHost } from "./links";
import { BLOCKS, parseLayout, type Block, type BlockOf, type BlockType } from "./schema";

const sample = () => structuredClone(SAMPLE) as { v: number; blocks: Record<string, unknown>[] };
const find = <T extends BlockType>(type: T) => parseLayout(sample())!.blocks.find((b) => b.type === type) as BlockOf<T>;

describe("parseLayout", () => {
  it("reads what the server accepts", () => expect(parseLayout(SAMPLE)).toEqual(SAMPLE));

  it("gives null for what is not a layout", () => {
    for (const raw of [null, undefined, "x", [], { v: 2, blocks: [] }, { v: 1 }]) expect(parseLayout(raw)).toBeNull();
  });

  it("keeps what it knows from a newer layout", () => {
    const raw = sample();
    raw.blocks.push(
      { id: "new1", type: "hologram", x: 0, y: 27, w: 2, h: 1 },
      { id: "new2", type: "constructor", x: 2, y: 27, w: 2, h: 1 },
    );
    raw.blocks[0]!.look = "future";
    raw.blocks[1]!.sparkles = true;
    const layout = parseLayout(raw)!;
    expect(layout.blocks).toHaveLength(SAMPLE.blocks.length);
    expect(layout.blocks[0]!.look).toBe(BLOCKS[layout.blocks[0]!.type].looks[0]!.name);
    expect(layout.blocks[1]).not.toHaveProperty("sparkles");
  });

  it("drops a block with a bad link or place and keeps the rest", () => {
    const raw = sample();
    raw.blocks.find((b) => b.type === "link")!.url = "javascript:alert(1)";
    raw.blocks.find((b) => b.type === "text")!.x = 11;
    const types = parseLayout(raw)!.blocks.map((b) => b.type);
    expect(types).toHaveLength(SAMPLE.blocks.length - 2);
    expect(types).not.toContain("link");
    expect(types).not.toContain("text");
  });

  it("keeps a block whose look it cannot read, and the layout too", () => {
    const raw = sample() as Record<string, unknown> & { blocks: Record<string, unknown>[] };
    raw.blocks[0]!.style = { bgType: "image", bg: "#000000" };
    raw.blocks[1]!.style = { bg: "url(x)" };
    raw.page = { bgType: "gradient", bg: "#000000" };
    raw.chat = { opacity: 120 };
    const layout = parseLayout(raw)!;
    expect(layout.blocks).toHaveLength(SAMPLE.blocks.length);
    expect(layout.blocks[0]!.style).toBeUndefined();
    expect(layout.blocks[1]!.style).toBeUndefined();
    expect(Object.keys(layout)).toEqual(["v", "blocks", "theme", "zone"]);
  });

  it("keeps one block of each id", () => {
    const raw = sample();
    raw.blocks.push({ ...raw.blocks[0]!, y: 20 });
    expect(parseLayout(raw)!.blocks).toHaveLength(SAMPLE.blocks.length);
  });
});

describe("BLOCKS", () => {
  it("creates blocks the schema reads, in their first look", () => {
    for (const [type, spec] of Object.entries(BLOCKS)) {
      const fresh = spec.create();
      const [first] = spec.looks;
      expect(fresh).toMatchObject({ type, look: first!.name, w: first!.w, h: first!.h });
      for (const look of spec.looks) expect([look.w >= look.minW, look.h >= look.minH]).toEqual([true, true]);
      const block = { ...fresh, id: "a", x: 0, y: 0, ...("url" in fresh && { url: "https://discord.gg/rivercat" }) };
      expect(parseLayout({ v: 1, blocks: [block] })?.blocks, type).toEqual([block]);
    }
  });
});

describe("links", () => {
  it("refuses what the server refuses", () => {
    for (const url of ["http://a.cz", "javascript:alert(1)", "https://u:p@a.cz", "nothing", "", `https://a.cz/${"a".repeat(501)}`])
      expect(safeHost(url), url).toBeNull();
    expect(safeHost("https://www.example.com/shop")).toBe("example.com");
    for (const url of [
      "https://discord.com/channels/1",
      "https://discord.gg",
      "https://discord.gg.evil.cz/a",
      "https://evil.cz/discord.gg/a",
    ])
      expect(isDiscordInvite(url), url).toBe(false);
    expect(isDiscordInvite("https://discord.gg/rivercat")).toBe(true);
    expect(isDiscordInvite("https://discord.com/invite/river-cat")).toBe(true);
    expect(platformHost("youtube", "https://youtube.com.evil.cz/x")).toBeNull();
    expect(platformHost("youtube", "https://m.youtube.com/@rivercat")).toBe("m.youtube.com");
    expect(platformHost("web", "https://shop.example.com")).toBe("shop.example.com");
  });

  it("names what stops a block from being published", () => {
    for (const block of parseLayout(SAMPLE)!.blocks) expect(blockProblem(block), block.type).toBeNull();
    const bad: Block[] = [
      { ...find("link"), url: "" },
      { ...find("link"), label: " " },
      { ...find("discord"), url: "https://example.com" },
      { ...find("links"), rows: [{ platform: "youtube", label: "", url: "https://example.com" }] },
      { ...find("schedule"), rows: [{ day: 0, start: "" }] },
      { ...find("countdown"), at: "" },
      { ...find("code"), code: "" },
      { ...find("code"), url: "http://example.com" },
    ];
    for (const block of bad) expect(blockProblem(block), JSON.stringify(block)).toEqual(expect.any(String));
  });
});

it("leaves out a block whose day or time does not exist, which no clock could show", () => {
  const spot = { look: "", x: 0, y: 0, w: 4, h: 2 };
  const schedule = { ...spot, id: "s", type: "schedule", tz: "Europe/Prague", rows: [] };
  const code = { ...spot, id: "c", type: "code", code: "A", ad: false };
  const ids = (...blocks: unknown[]) => parseLayout({ v: 1, blocks })!.blocks.map((b) => b.id);
  expect(ids({ ...schedule, rows: [{ day: 0, start: "18:00", end: "02:00" }], pause: "2027-02-28" })).toEqual(["s"]);
  expect(ids({ ...schedule, rows: [{ day: 0, start: "25:00" }] })).toEqual([]);
  expect(ids({ ...schedule, pause: "soon" })).toEqual([]);
  expect(ids({ ...code, until: { day: "2027-02-30", tz: "Europe/Prague" } })).toEqual([]);
});

it("finds a clip in its link", () => {
  const id = "clip_01JABCDEFGHJKMNPQRSTVWXYZ0";
  for (const link of [id, ` ${id} `, `https://kick.com/rivercat/clips/${id}`, `https://kick.com/rivercat?clip=${id}&t=1`])
    expect(clipIdOf(link), link).toBe(id);
  for (const link of ["", "https://kick.com/rivercat", "clip_short", `${id}${"A".repeat(40)}`])
    expect(clipIdOf(link), link).toBeUndefined();
});
