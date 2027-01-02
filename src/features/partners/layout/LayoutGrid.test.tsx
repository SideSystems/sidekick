import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { time } = vi.hoisted(() => ({ time: { now: 0 } }));
vi.mock("@/components/useNow", () => ({ useNow: () => time.now }));

import SAMPLE from "../../../../server/testing/layout-sample.json";
import { BlockIcon, loadIcons, loadLogos } from "./BlockIcon";
import type { BlockContext } from "./blocks/parts";
import { readingOrder } from "./grid";
import { LayoutGrid } from "./LayoutGrid";
import { BLOCKS, parseLayout, type Block, type BlockOf, type BlockType, type Layout } from "./schema";

const layout = parseLayout(SAMPLE)!;
const ctx: BlockContext = { slug: "rivercat", live: false, blerpName: null, interactive: true };
const draw = (shown: Layout, more?: { narrow?: boolean; ctx?: BlockContext }) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <LayoutGrid layout={shown} ctx={ctx} {...more} />
    </QueryClientProvider>,
  );
const find = <T extends BlockType>(type: T) => layout.blocks.find((b) => b.type === type) as BlockOf<T>;
/** What Kick would have said. */
const client = new QueryClient();
client.setQueryData(["channel-goals", "rivercat"], [{ id: "g", type: "followers", current: 1840, target: 2000, endsAt: null }]);
client.setQueryData(["web-channel", "rivercat"], {
  about: { recentCategories: [{ name: "Starfall Tactics", slug: "s", imageUrl: null }] },
});
for (const sort of ["week", "newest"]) client.setQueryData(["partner-clips", "rivercat", sort], []);
client.setQueryData(["clip", find("clip").clip], null);
for (const signedIn of [true, false]) client.setQueryData(["channel-videos", "rivercat", signedIn], []);
const one = (block: Block, more?: Parameters<typeof draw>[1]) => draw({ v: 1, blocks: [block] }, more);
const ids = (html: string) => [...html.matchAll(/data-block="(\w+)"/g)].map((m) => m[1]);

beforeAll(() => Promise.all([loadIcons(), loadLogos()]));
// Before the sample's break ends.
beforeEach(() => void (time.now = Date.parse("2027-01-02T12:00:00Z")));

it("draws every block of the sample, in every look", () => {
  const text: Record<BlockType, string> = {
    spotify: "Zrovna je ticho",
    discord: "Přidej se na Discord",
    blerp: "Pošli mi zvuk",
    schedule: "Noční hraní",
    countdown: "Subathon",
    links: "youtube.com",
    list: "Ryzen 7",
    link: "Můj e-shop",
    text: "občas vařím",
    code: "RIVERCAT10",
    faq: "Přesně v rozvrhu.",
    team: "Hlavní moderátor",
    card: "Můj setup",
    clip: "No clip right now",
    gallery: "No clip right now",
    recordings: "No recordings right now",
    supporters: "Top KICKs gifters",
    friends: "Kamarádi",
    emotes: "Emotes",
    goals: "1,840",
    game: "Starfall Tactics",
  };
  for (const block of layout.blocks)
    for (const look of BLOCKS[block.type].looks) {
      if (block.type === "links" && (look.name === "buttons" || look.name === "icons")) continue;
      expect(one({ ...block, look: look.name }), `${block.type} ${look.name}`).toContain(
        block.type === "schedule" && look.name === "next" ? "Back on" : text[block.type],
      );
    }
});

it("a countdown is over only at its time", () => {
  const block = { ...find("countdown"), at: "2027-01-02T12:00:00Z", done: "Go!" };
  time.now -= 500;
  expect(one(block)).not.toContain("Go!");
  time.now += 500;
  expect(one(block)).toContain("Go!");
});

it("the days of the schedule keep the order of the clock", () => {
  const rows = [
    { day: 0, start: "18:00", title: "Early" },
    { day: 0, start: "20:00", title: "Late" },
  ];
  // Monday 19:00 in Prague: the early one is next week's by now.
  time.now = Date.parse("2027-01-04T18:00:00Z");
  for (const look of ["week", "list"])
    expect(one({ ...find("schedule"), rows, look, pause: undefined, tz: "Europe/Prague" }), look).toMatch(/Early.*Late/s);
});

it("names the real host of every link", () => {
  for (const type of ["link", "code"] as const)
    for (const look of BLOCKS[type].looks)
      expect(one({ ...find(type), look: look.name }), `${type} ${look.name}`).toContain(">example.com<");
  for (const look of BLOCKS.links.looks) expect(one({ ...find("links"), look: look.name }), look.name).toContain("shop.example.com</span>");
});

it("shows text as text", () => {
  const html = one({ ...find("text"), title: "<img src=x>" });
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).not.toContain("<img");
});

it("says so when nothing plays", () => {
  expect(one(find("spotify"))).toContain("Zrovna je ticho");
  expect(one({ ...find("spotify"), idle: undefined })).toContain("Nothing is playing right now");
});

it("a finished countdown keeps its place", () => {
  const over = { ...find("countdown"), at: "2020-01-01T00:00:00Z" };
  expect(one(over)).toContain("Subathon běží!");
  expect(one({ ...over, done: undefined })).toContain("It&#x27;s here!");
});

it("narrow goes in reading order", () => {
  const html = draw(layout, { narrow: true });
  expect(ids(html)).toEqual(readingOrder(layout.blocks).map((b) => b.id));
  expect(html).not.toMatch(/grid-column:\d+ \/ span/);
  expect(draw(layout)).toMatch(/grid-column:\d+ \/ span/);
});

it("an ended code cannot be copied", () => {
  const html = one({ ...find("code"), until: { day: "2020-01-01", tz: "Europe/Prague" } });
  expect(html).toContain("Ended");
  expect(html).toMatch(/<button[^>]*disabled/);
  expect(one({ ...find("code"), until: undefined })).not.toMatch(/<button[^>]*disabled=""/);
});

it("a code says it is an advertisement", () => {
  for (const look of BLOCKS.code.looks) {
    const html = one({ ...find("code"), look: look.name });
    expect(html.indexOf("Advertisement"), look.name).toBeGreaterThan(-1);
    expect(html.indexOf("Advertisement"), look.name).toBeLessThan(html.indexOf(">example.com<"));
  }
});

it("an unknown icon is a globe", () => {
  const icon = (name: string) => renderToStaticMarkup(<BlockIcon name={name} />);
  expect(icon("lucide:Gift")).toContain("lucide-gift");
  for (const name of ["lucide:NoSuchIcon", "lucide:constructor", "brand:nobody", "logo:nobody", "logo:constructor", "own:1", ""])
    expect(icon(name), name).toContain("lucide-globe");
});

it("draws a logo, and every logo has a name the server takes", async () => {
  const logos = await loadLogos();
  expect(renderToStaticMarkup(<BlockIcon name="logo:steam" />)).toContain(logos.steam!.path);
  // The pattern of `icon` in server/api/_layout.js.
  expect(Object.keys(logos).filter((slug) => !/^[a-z0-9_]{1,40}$/.test(slug))).toEqual([]);
});

it("an empty block is drawn only in the dashboard", () => {
  const empty = { ...find("team"), title: "Crew", rows: [] };
  expect(one(empty)).not.toContain("Crew");
  expect(one(empty, { ctx: { ...ctx, interactive: false } })).toContain("Crew");
});

it("nothing opens from the dashboard", () => expect(draw(layout, { ctx: { ...ctx, interactive: false } })).not.toContain("<button"));

it("puts the content where the partner wants it, in every block and look", () => {
  for (const block of layout.blocks)
    for (const look of BLOCKS[block.type].looks) {
      const html = one({ ...block, look: look.name, align: { x: "right", y: "bottom" } });
      expect(html, `${block.type} ${look.name}`).toContain("--ax:flex-end;--tx:right");
      expect(html, `${block.type} ${look.name}`).toContain("--ay:flex-end");
      expect(one({ ...block, look: look.name, align: undefined })).not.toContain("--ax:");
    }
});

it("keeps a card whose only picture is not approved yet, as its colour", () => {
  const card: BlockOf<"card"> = { ...find("card"), title: undefined, titleIcon: undefined, text: "", url: undefined };
  const bare = one({ ...card, look: "banner", bg: "#9a6d46", bg2: undefined, dark: 0 });
  expect(bare).toContain("#9a6d46");
  expect(one({ ...card, look: "banner", bg: "#9a6d46", dark: undefined })).not.toContain("#9a6d46");
});
