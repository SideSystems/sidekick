/**
 * The blocks a partner puts on their channel. The server checks them strictly when they are saved (server/api/_layout.js); this reading is
 * forgiving, so an app older than the layout still shows the blocks it knows. Both read server/testing/layout-sample.json in tests.
 */
import { z } from "zod";
import { t } from "@/i18n";
import { COLS, MAX_ROWS } from "./grid";
import { isChannelName, isDay, isDiscordInvite, LINK_PLATFORMS, platformHost, safeHost } from "./links";

const text = z.string();
const maybe = z.string().optional();

/** `HH:MM` */
const time = z.iso.time({ precision: -1 });

const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .optional();

/** `bg` is also the colour under a picture, and all there is of one that viewers may not see yet. `dark` is black over it, in percent. */
const PICTURE = {
  picture: z
    .string()
    .regex(/^own:[0-9a-f-]{36}\.jpg$/)
    .optional(),
  dark: z.int().min(0).max(100).optional(),
};

/** How something looks. What is left out takes the viewer's theme. Only colours and whole numbers, because they end up in CSS. */
const StyleSchema = z
  .object({
    bgType: z.enum(["color", "gradient", "picture", "none"]).optional(),
    bg: color,
    /** Where a gradient ends. */
    bg2: color,
    ...PICTURE,
    opacity: z.int().min(0).max(100).optional(),
    button: color,
    accent: color,
    text: color,
    radius: z.int().min(0).max(28).optional(),
  })
  .refine((s) => !s.bgType || s.bgType === "none" || (s.bg && (s.bgType !== "gradient" || s.bg2)));
export type Style = z.infer<typeof StyleSchema>;
/** One this version cannot read is as if it was not set. */
const style = StyleSchema.optional().catch(undefined);

/** All the blocks, what is behind them, the whole page, and its chat. */
const PARTS = { theme: style, zone: style, page: style, chat: style };
export type LookPart = keyof typeof PARTS;
export type ChannelLook = Partial<Record<LookPart, Style>>;

/** Where the content of a block sits; what is left out is as the look has it. */
const align = z
  .object({ x: z.enum(["left", "center", "right"]).optional(), y: z.enum(["top", "middle", "bottom"]).optional() })
  .optional()
  .catch(undefined);
export type Align = NonNullable<z.infer<typeof align>>;

const base = {
  id: z.string().min(1),
  look: z.string(),
  x: z.int().min(0),
  y: z.int().min(0),
  w: z.int().min(1),
  h: z.int().min(1),
  title: maybe,
  titleIcon: maybe,
  style,
  align,
};

const CLIP_ID = /^clip_[A-Za-z0-9]{10,40}$/;
/** How many clips or recordings. */
const COUNTS = [z.literal(3), z.literal(4), z.literal(6)] as const;

/** What a field may hold only once the block is finished is left unchecked in a draft. */
const shapes = (draft: boolean) => {
  const done = (check: (value: string) => boolean) => text.refine((value) => draft || check(value));
  const day = done(isDay);
  const url = done((value) => safeHost(value) !== null);
  return {
    spotify: z.object({ ...base, type: z.literal("spotify"), idle: maybe }),
    discord: z.object({ ...base, type: z.literal("discord"), label: text, url: done(isDiscordInvite), icon: maybe, cta: maybe }),
    blerp: z.object({ ...base, type: z.literal("blerp"), text: maybe }),
    schedule: z.object({
      ...base,
      type: z.literal("schedule"),
      tz: text.refine(isTimeZone),
      pause: day.optional(),
      liveText: maybe,
      freeText: maybe,
      rows: z.array(z.object({ day: z.int().min(0).max(6), start: draft ? text : time, end: time.optional(), title: maybe })),
    }),
    countdown: z.object({
      ...base,
      type: z.literal("countdown"),
      at: done((value) => !Number.isNaN(Date.parse(value))),
      done: maybe,
    }),
    links: z.object({
      ...base,
      type: z.literal("links"),
      rows: z.array(
        z
          .object({ platform: z.enum(LINK_PLATFORMS), label: text, url, icon: maybe, note: maybe, color: color.catch(undefined) })
          .refine((row) => draft || platformHost(row.platform, row.url) !== null),
      ),
    }),
    list: z.object({ ...base, type: z.literal("list"), rows: z.array(z.object({ name: text, value: text, icon: maybe })) }),
    link: z.object({ ...base, type: z.literal("link"), label: text, url, icon: maybe, cta: maybe }),
    text: z.object({ ...base, type: z.literal("text"), text }),
    code: z.object({
      ...base,
      type: z.literal("code"),
      value: maybe,
      code: text,
      url: url.optional(),
      until: z.object({ day, tz: text.refine(isTimeZone) }).optional(),
      ad: z.boolean(),
    }),
    faq: z.object({ ...base, type: z.literal("faq"), rows: z.array(z.object({ q: text, a: text })) }),
    team: z.object({ ...base, type: z.literal("team"), rows: z.array(z.object({ name: text, role: text })) }),
    card: z.object({
      ...base,
      type: z.literal("card"),
      text,
      bg: color,
      /** Where the banner's gradient ends. */
      bg2: color,
      /** The colour of the words over the banner. */
      ink: color,
      ...PICTURE,
      /** Which part of the picture a low banner shows, in percent from the top. */
      focus: z.int().min(0).max(100).optional(),
      /** Says what is on a picture that has no words over it. */
      alt: maybe,
      /** Of the banner with a description under it; without one it takes the space that is left. */
      height: z.int().min(48).max(240).optional(),
      url: url.optional(),
      cta: maybe,
    }),
    game: z.object({ ...base, type: z.literal("game"), past: z.boolean() }),
    goals: z.object({ ...base, type: z.literal("goals") }),
    /** Without a clip it is the most watched one of the week. */
    clip: z.object({ ...base, type: z.literal("clip"), clip: text.regex(CLIP_ID).optional() }),
    gallery: z.object({ ...base, type: z.literal("gallery"), sort: z.enum(["week", "newest"]), count: z.union(COUNTS) }),
    recordings: z.object({ ...base, type: z.literal("recordings"), count: z.union(COUNTS) }),
    supporters: z.object({
      ...base,
      type: z.literal("supporters"),
      source: z.enum(["subs", "kicks"]),
      period: z.enum(["week", "month", "allTime"]),
      count: z.union([z.literal(3), z.literal(5), z.literal(10)]),
    }),
    friends: z.object({
      ...base,
      type: z.literal("friends"),
      liveFirst: z.boolean(),
      rows: z.array(z.object({ slug: done(isChannelName) })),
    }),
    emotes: z.object({ ...base, type: z.literal("emotes"), source: z.enum(["all", "kick", "7tv"]) }),
  };
};
const SHAPES = shapes(false);
const DRAFT_SHAPES = shapes(true);

export type BlockType = keyof typeof SHAPES;
type Shapes = { [T in BlockType]: z.infer<(typeof SHAPES)[T]> };
export type Block = Shapes[BlockType];
export type BlockOf<T extends BlockType> = Shapes[T];
/** A block that has no place yet. */
export type NewBlock = { [T in BlockType]: Omit<Shapes[T], "id" | "x" | "y"> }[BlockType];

export interface Layout extends ChannelLook {
  v: 1;
  blocks: Block[];
}

export interface LookSpec {
  name: string;
  /** In English, for `t()`. */
  label: string;
  /** The size the look gives its block, and the smallest it can be read at. */
  w: number;
  h: number;
  minW: number;
  minH: number;
}

/** How the dashboard sorts the blocks. */
export type BlockGroup = "about" | "links" | "stream" | "videos" | "community" | "sound";

export interface BlockSpec {
  label: string;
  group: BlockGroup;
  /** The first is the default. */
  looks: readonly LookSpec[];
  /** Whether a channel may have more than one. */
  repeat: boolean;
  create(): NewBlock;
}

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The zone of this computer. */
export const homeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const look = (name: string, label: string, w: number, h: number, minW: number, minH: number): LookSpec => ({
  name,
  label,
  w,
  h,
  minW,
  minH,
});

/** Every block there is, in the order the dashboard offers them. */
export const BLOCKS: Record<BlockType, BlockSpec> = {
  spotify: {
    label: "Spotify",
    group: "sound",
    looks: [look("row", "Row", 4, 1, 3, 1), look("cover", "Big cover", 4, 2, 4, 2), look("record", "Record from its sleeve", 3, 3, 3, 3)],
    repeat: false,
    create: () => ({ type: "spotify", look: "row", w: 4, h: 1 }),
  },
  discord: {
    label: "Discord",
    group: "links",
    looks: [look("row", "Row", 4, 1, 3, 1), look("button", "Coloured button", 4, 1, 3, 1), look("card", "Big card", 4, 3, 3, 2)],
    repeat: false,
    create: () => ({ type: "discord", look: "row", w: 4, h: 1, label: t("Join my Discord"), url: "" }),
  },
  blerp: {
    label: "Blerp",
    group: "sound",
    looks: [look("row", "Row", 4, 1, 3, 1), look("card", "Big card", 4, 2, 3, 2)],
    repeat: false,
    create: () => ({ type: "blerp", look: "row", w: 4, h: 1 }),
  },
  schedule: {
    label: "Stream schedule",
    group: "stream",
    looks: [look("list", "List", 7, 4, 5, 3), look("week", "Whole week", 12, 3, 8, 2), look("next", "Next stream only", 5, 2, 4, 2)],
    repeat: false,
    create: () => ({ type: "schedule", look: "list", w: 7, h: 4, tz: homeZone(), rows: [{ day: 0, start: "18:00", end: "22:00" }] }),
  },
  countdown: {
    label: "Countdown",
    group: "stream",
    looks: [look("numbers", "Numbers", 4, 2, 4, 2), look("flip", "Flip clock", 5, 2, 4, 2), look("line", "One line", 6, 1, 5, 1)],
    repeat: true,
    create: () => {
      const at = new Date(Date.now() + 3 * 86_400_000);
      at.setMinutes(0, 0, 0);
      return { type: "countdown", look: "numbers", w: 4, h: 2, title: t("Starts in"), at: at.toISOString() };
    },
  },
  links: {
    label: "Links and socials",
    group: "links",
    looks: [
      look("list", "Vertical list", 4, 3, 3, 2),
      look("brand", "Vertical in colours", 4, 3, 3, 2),
      look("cards", "Cards", 6, 2, 4, 2),
      look("buttons", "Buttons in a row", 6, 1, 3, 1),
      look("icons", "Icons only", 4, 1, 2, 1),
    ],
    repeat: false,
    create: () => ({ type: "links", look: "list", w: 4, h: 3, rows: [] }),
  },
  list: {
    label: "List",
    group: "about",
    looks: [look("table", "Table", 4, 3, 3, 2), look("tiles", "Tiles", 5, 2, 3, 2), look("names", "Highlighted names", 4, 3, 3, 2)],
    repeat: true,
    create: () => ({ type: "list", look: "table", w: 4, h: 3, rows: [] }),
  },
  link: {
    label: "One link",
    group: "links",
    looks: [look("row", "Row", 4, 1, 3, 1), look("button", "Coloured button", 4, 1, 3, 1), look("card", "Big card", 4, 2, 3, 2)],
    repeat: true,
    create: () => ({ type: "link", look: "row", w: 4, h: 1, label: t("My shop"), url: "" }),
  },
  text: {
    label: "Text",
    group: "about",
    looks: [
      look("plain", "Plain", 4, 2, 2, 1),
      look("highlight", "Highlighted", 4, 2, 2, 1),
      look("banner", "Centred heading", 12, 2, 4, 1),
    ],
    repeat: true,
    create: () => ({ type: "text", look: "plain", w: 4, h: 2, title: t("Hi!"), text: "" }),
  },
  code: {
    label: "Discount code",
    group: "links",
    looks: [
      look("coupon", "Coupon", 4, 2, 4, 2),
      look("voucher", "Coloured voucher", 4, 3, 3, 3),
      look("large", "Big coupon", 4, 4, 3, 4),
      look("line", "One line", 8, 1, 7, 1),
    ],
    repeat: true,
    create: () => ({ type: "code", look: "coupon", w: 4, h: 2, title: t("Discount"), code: t("CODE"), ad: true }),
  },
  faq: {
    label: "Questions",
    group: "about",
    looks: [look("fold", "Folded", 6, 3, 4, 2), look("open", "All open", 6, 5, 4, 2)],
    repeat: false,
    create: () => ({ type: "faq", look: "fold", w: 6, h: 3, rows: [{ q: t("When do you stream?"), a: "" }] }),
  },
  team: {
    label: "Team",
    group: "community",
    looks: [look("list", "List", 4, 3, 3, 2), look("cards", "Cards", 6, 2, 4, 2)],
    repeat: false,
    create: () => ({ type: "team", look: "list", w: 4, h: 3, rows: [] }),
  },
  card: {
    label: "Card with a banner",
    group: "about",
    looks: [
      look("banner", "Banner and description", 4, 4, 3, 2),
      look("side", "Banner on the left", 6, 2, 5, 2),
      look("over", "Everything on the banner", 4, 3, 3, 2),
      look("only", "Banner only", 4, 2, 3, 1),
    ],
    repeat: true,
    create: () => ({
      type: "card",
      look: "banner",
      w: 4,
      h: 4,
      title: t("My setup"),
      text: "",
      bg: "#3a4a8c",
      bg2: "#8a4a9e",
    }),
  },
  game: {
    label: "Playing now",
    group: "stream",
    looks: [look("cover", "Cover and name", 4, 2, 3, 2), look("banner", "Wide banner", 5, 2, 3, 2)],
    repeat: false,
    create: () => ({ type: "game", look: "cover", w: 4, h: 2, past: true }),
  },
  goals: {
    label: "Goals",
    group: "stream",
    looks: [look("bars", "Bars", 4, 2, 3, 2), look("rings", "Rings", 6, 2, 5, 1)],
    repeat: false,
    create: () => ({ type: "goals", look: "bars", w: 4, h: 2 }),
  },
  clip: {
    label: "Clip",
    group: "videos",
    looks: [look("large", "Big preview", 4, 3, 3, 3), look("row", "Row", 4, 1, 3, 1)],
    repeat: true,
    create: () => ({ type: "clip", look: "large", w: 4, h: 3 }),
  },
  gallery: {
    label: "Clip gallery",
    group: "videos",
    looks: [look("grid", "Grid", 8, 3, 4, 3), look("slide", "Sliding row", 6, 3, 3, 3)],
    repeat: false,
    create: () => ({ type: "gallery", look: "grid", w: 8, h: 3, sort: "week", count: 4 }),
  },
  recordings: {
    label: "Latest recordings",
    group: "videos",
    looks: [look("grid", "Previews", 8, 3, 4, 3), look("list", "List", 5, 4, 3, 2)],
    repeat: false,
    create: () => ({ type: "recordings", look: "grid", w: 8, h: 3, count: 4 }),
  },
  supporters: {
    label: "Top supporters",
    group: "community",
    looks: [look("list", "List", 4, 4, 3, 2), look("podium", "Podium", 5, 3, 4, 3)],
    repeat: false,
    create: () => ({ type: "supporters", look: "list", w: 4, h: 4, source: "subs", period: "month", count: 5 }),
  },
  friends: {
    label: "Befriended streamers",
    group: "community",
    looks: [look("list", "List", 4, 3, 3, 2), look("row", "Pictures in a row", 6, 2, 3, 2)],
    repeat: false,
    create: () => ({ type: "friends", look: "list", w: 4, h: 3, liveFirst: true, rows: [] }),
  },
  emotes: {
    label: "Channel emotes",
    group: "community",
    looks: [look("grid", "Grid", 4, 2, 3, 2), look("large", "Big", 5, 3, 3, 2)],
    repeat: false,
    create: () => ({ type: "emotes", look: "grid", w: 4, h: 2, source: "all" }),
  },
};

/** Reads a saved layout block by block: an unknown or broken one is left out, an unknown look is the type's first. Null for no layout. */
export const parseLayout = (raw: unknown) => parseWith(SHAPES, raw);
/** Reads a draft saved on this computer, whose blocks may not be finished. */
export const parseDraft = (raw: unknown) => parseWith(DRAFT_SHAPES, raw);

function parseWith(known: typeof SHAPES, raw: unknown): Layout | null {
  const outer = z.object({ ...PARTS, v: z.literal(1), blocks: z.array(z.record(z.string(), z.unknown())) }).safeParse(raw);
  if (!outer.success) return null;
  const blocks: Block[] = [];
  for (const saved of outer.data.blocks) {
    if (typeof saved.type !== "string" || !Object.hasOwn(known, saved.type)) continue;
    const type = saved.type as BlockType;
    const { looks } = BLOCKS[type];
    const block = known[type].safeParse({ ...saved, look: looks.some((l) => l.name === saved.look) ? saved.look : looks[0]!.name }).data;
    if (!block || block.x + block.w > COLS || block.y + block.h > MAX_ROWS || blocks.some((b) => b.id === block.id)) continue;
    blocks.push(block);
  }
  const { theme, zone, page, chat } = outer.data;
  // A part that is not set is left out, so that the same layout is the same text.
  return { v: 1, blocks, ...(theme && { theme }), ...(zone && { zone }), ...(page && { page }), ...(chat && { chat }) };
}
