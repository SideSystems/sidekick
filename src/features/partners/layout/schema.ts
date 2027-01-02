/**
 * The blocks a partner puts on their channel. The server checks them strictly when they are saved (server/api/_layout.js); this reading is
 * forgiving, so an app older than the layout still shows the blocks it knows. Both read server/testing/layout-sample.json in tests.
 */
import { z } from "zod";
import { t } from "@/i18n";
import { COLS, MAX_ROWS } from "./grid";
import { isDay, isDiscordInvite, LINK_PLATFORMS, platformHost, safeHost } from "./links";

const text = z.string();
const maybe = z.string().optional();

/** `HH:MM` */
const time = z.iso.time({ precision: -1 });

const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .optional();

/** How something looks. What is left out takes the viewer's theme. Only colours and whole numbers, because they end up in CSS. */
const StyleSchema = z
  .object({
    bgType: z.enum(["color", "gradient", "none"]).optional(),
    bg: color,
    /** Where a gradient ends. */
    bg2: color,
    opacity: z.int().min(0).max(100).optional(),
    button: color,
    accent: color,
    text: color,
    radius: z.int().min(0).max(28).optional(),
  })
  .refine((s) => (s.bgType !== "color" && s.bgType !== "gradient") || (s.bg && (s.bgType === "color" || s.bg2)));
export type Style = z.infer<typeof StyleSchema>;
/** One this version cannot read is as if it was not set. */
const style = StyleSchema.optional().catch(undefined);

/** All the blocks, what is behind them, the whole page, and its chat. */
const PARTS = { theme: style, zone: style, page: style, chat: style };
export type LookPart = keyof typeof PARTS;
export type ChannelLook = Partial<Record<LookPart, Style>>;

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
};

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

export interface BlockSpec {
  label: string;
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
    looks: [look("row", "Row", 4, 1, 3, 1), look("cover", "Big cover", 4, 2, 4, 2), look("record", "Record from its sleeve", 3, 3, 3, 3)],
    repeat: false,
    create: () => ({ type: "spotify", look: "row", w: 4, h: 1 }),
  },
  discord: {
    label: "Discord",
    looks: [look("row", "Row", 4, 1, 3, 1), look("button", "Coloured button", 4, 1, 3, 1), look("card", "Big card", 4, 3, 3, 2)],
    repeat: false,
    create: () => ({ type: "discord", look: "row", w: 4, h: 1, label: t("Join my Discord"), url: "" }),
  },
  blerp: {
    label: "Blerp",
    looks: [look("row", "Row", 4, 1, 3, 1), look("card", "Big card", 4, 2, 3, 2)],
    repeat: false,
    create: () => ({ type: "blerp", look: "row", w: 4, h: 1 }),
  },
  schedule: {
    label: "Stream schedule",
    looks: [look("list", "List", 7, 4, 5, 3), look("week", "Whole week", 12, 3, 8, 2), look("next", "Next stream only", 5, 2, 4, 2)],
    repeat: false,
    create: () => ({ type: "schedule", look: "list", w: 7, h: 4, tz: homeZone(), rows: [{ day: 0, start: "18:00", end: "22:00" }] }),
  },
  countdown: {
    label: "Countdown",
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
    looks: [look("table", "Table", 4, 3, 3, 2), look("tiles", "Tiles", 5, 2, 3, 2), look("names", "Highlighted names", 4, 3, 3, 2)],
    repeat: true,
    create: () => ({ type: "list", look: "table", w: 4, h: 3, rows: [] }),
  },
  link: {
    label: "One link",
    looks: [look("row", "Row", 4, 1, 3, 1), look("button", "Coloured button", 4, 1, 3, 1), look("card", "Big card", 4, 2, 3, 2)],
    repeat: true,
    create: () => ({ type: "link", look: "row", w: 4, h: 1, label: t("My shop"), url: "" }),
  },
  text: {
    label: "Text",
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
    looks: [look("fold", "Folded", 6, 3, 4, 2), look("open", "All open", 6, 5, 4, 2)],
    repeat: false,
    create: () => ({ type: "faq", look: "fold", w: 6, h: 3, rows: [{ q: t("When do you stream?"), a: "" }] }),
  },
  team: {
    label: "Team",
    looks: [look("list", "List", 4, 3, 3, 2), look("cards", "Cards", 6, 2, 4, 2)],
    repeat: false,
    create: () => ({ type: "team", look: "list", w: 4, h: 3, rows: [] }),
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
