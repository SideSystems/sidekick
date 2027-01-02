/**
 * What is being edited in the Streamer Dashboard. Every change is kept on disk, one draft per channel, until it is published or
 * discarded, so neither a restart nor a refused publish loses it.
 */
import { z } from "zod";
import { create } from "zustand";
import { KickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { readPersisted, writePersisted } from "@/lib/persist";
import { COLS, firstFree, MAX_BLOCKS, place, type Spot } from "../layout/grid";
import { blerpNameOf, blockProblem } from "../layout/links";
import {
  BLOCKS,
  parseDraft,
  parseLayout,
  type Block,
  type BlockType,
  type ChannelLook,
  type Layout,
  type LookPart,
  type Style,
} from "../layout/schema";
import { onlyFiles } from "../layout/pictures";
import { usable, useMedia, type Media } from "./media";

const WRITE_MS = 400;
/** The server takes no more (server/api/_layout.js). */
const MAX_BYTES = 32 * 1024;

/** The server's answer about a channel the user may edit. */
export interface DashboardAnswer {
  kickUserId: number;
  slug: string;
  name: string;
  avatarUrl: string | null;
  layout: unknown;
  /** The published version, for the next save to start from. */
  at: string | null;
  by: string | null;
  spotifyHidden: boolean;
  blerpHidden: boolean;
  blerpName: string | null;
  hasDiscord: boolean;
  /** The partner's own pictures. */
  media?: Media[];
  /** Only for the partner. */
  editors?: { kickUserId: number; slug: string; name: string; avatarUrl: string | null }[];
}

export interface Content {
  layout: Layout;
  spotifyHidden: boolean;
  blerpHidden: boolean;
  blerpName: string;
}

export type PublishResult = "ok" | "changed" | "no_access" | "too_big" | "refused" | "no_picture" | "error";

interface DraftState {
  partnerId: number | null;
  /** The published version this draft started from, and who published it. */
  base: string | null;
  by: string | null;
  published: Content;
  content: Content;
  selected: string | null;
  /** Somebody published since `base`. */
  conflict: { by: string | null; at: string | null } | null;
  /** The published layout has something this version does not know and would delete, so nothing can be changed. */
  outdated: boolean;
  open(partnerId: number, server: DashboardAnswer): Promise<void>;
  select(id: string | null): void;
  set(change: Partial<Omit<Content, "layout">>): void;
  add(type: BlockType, at?: { x: number; y: number }): boolean;
  move(id: string, to: Partial<Spot>): boolean;
  update(id: string, change: object): void;
  setLook(id: string, look: string): boolean;
  /** Changes how all the blocks, their background, the page or the chat look; a value of undefined puts the default back. */
  setStyle(part: LookPart, change: Partial<Style>): void;
  /** Replaces all four parts at once. What single blocks have of their own stays. */
  setTheme(look: ChannelLook): void;
  remove(id: string): void;
  /** Takes the own pictures that are not among `known` out of the blocks and backgrounds. */
  keepPictures(known: ReadonlySet<string>): void;
  discard(): void;
  publish(): Promise<PublishResult>;
  resolve(choice: "theirs" | "mine"): Promise<PublishResult>;
}

const EMPTY: Content = { layout: { v: 1, blocks: [] }, spotifyHidden: false, blerpHidden: false, blerpName: "" };

const StoredSchema = z.object({
  base: z.string().nullable(),
  layout: z.unknown(),
  spotifyHidden: z.boolean(),
  blerpHidden: z.boolean(),
  blerpName: z.string(),
});

const keyOf = (partnerId: number) => `dashboard-draft-${partnerId}`;
const same = (a: Content, b: Content) => a === b || plain(a) === plain(b);

function contentOf(server: DashboardAnswer): Content {
  return {
    // Without pictures an admin turned down, which the server would refuse.
    layout: onlyFiles(parseLayout(server.layout) ?? EMPTY.layout, usable(server.media)),
    spotifyHidden: server.spotifyHidden,
    blerpHidden: server.blerpHidden,
    blerpName: server.blerpName ?? "",
  };
}

/** A value as text whatever the order of its fields, which the database does not keep. */
const plain = (value: unknown) =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

const isOutdated = (server: DashboardAnswer) => server.layout !== null && plain(server.layout) !== plain(parseLayout(server.layout));

/** Without the characters the server refuses: a tab from a spreadsheet, control ones and those that turn the text around. */
function clean<T>(value: T): T {
  if (typeof value === "string") return value.replace(/\t/g, " ").replace(/(?!\n)[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "") as T;
  if (Array.isArray(value)) return value.map(clean) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)])) as T;
  return value;
}

export const isDirty = (s: Pick<DraftState, "content" | "published">) => !same(s.content, s.published);

let timer: ReturnType<typeof setTimeout> | undefined;
/** Opening another channel makes the answer for the one before it late. */
let opening = 0;
/** The layout from before the first look tried on a block, so that trying others does not push its neighbours further each time. */
let tried: { id: string; blocks: Block[] } | null = null;

/** Writes the draft to disk now instead of after the short wait. */
export async function flushDraft(): Promise<void> {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  const { partnerId, base, content, published } = useDraft.getState();
  if (partnerId === null) return;
  await writePersisted(keyOf(partnerId), same(content, published) ? null : { base, ...content }).catch(() => {});
}

function writeSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void flushDraft(), WRITE_MS);
}

/** A style after a change, or undefined when nothing of it is set any more. */
export function withStyle(now: Style | undefined, change: Partial<Style>): Style | undefined {
  const set = Object.entries({ ...now, ...change }).filter(([, value]) => value !== undefined);
  return set.length > 0 ? (Object.fromEntries(set) as Style) : undefined;
}

const newId = () => Math.random().toString(36).slice(2, 10) || "b";

export const useDraft = create<DraftState>()((set, get) => {
  const change = (content: Partial<Content>, more: Partial<DraftState> = {}) => {
    // A draft without what this version cannot read would delete it once the app is updated.
    if (get().outdated) return;
    set({ content: { ...get().content, ...content }, ...more });
    writeSoon();
  };
  const blocks = () => get().content.layout.blocks;
  const setBlocks = (next: Block[], more?: Partial<DraftState>) => change({ layout: { ...get().content.layout, blocks: next } }, more);
  const ask = () => call<DashboardAnswer>("partners_dashboard", { kickUserId: get().partnerId });
  const refused = (error: unknown): PublishResult => {
    const status = error instanceof KickError ? error.status : undefined;
    if (error instanceof KickError && error.detail === "no_picture") return "no_picture";
    return status === 403 ? "no_access" : status === 400 ? "refused" : "error";
  };

  return {
    partnerId: null,
    base: null,
    by: null,
    published: EMPTY,
    content: EMPTY,
    selected: null,
    conflict: null,
    outdated: false,

    async open(partnerId, server) {
      const turn = ++opening;
      await flushDraft();
      const stored = await readPersisted(keyOf(partnerId), StoredSchema).catch(() => undefined);
      if (turn !== opening) return;
      tried = null;
      const published = contentOf(server);
      const layout = stored && onlyFiles(parseDraft(stored.layout), usable(server.media));
      useMedia.setState({ partnerId, items: server.media ?? [] });
      const content = layout
        ? { layout, spotifyHidden: stored.spotifyHidden, blerpHidden: stored.blerpHidden, blerpName: stored.blerpName }
        : published;
      const mine = layout !== undefined && layout !== null && !same(content, published);
      const base = mine ? stored!.base : server.at;
      set({
        partnerId,
        base,
        by: server.by,
        published,
        content: mine ? content : published,
        selected: null,
        conflict: base === server.at ? null : { by: server.by, at: server.at },
        outdated: isOutdated(server),
      });
    },

    select: (selected) => set({ selected }),
    set: (next) => change(next),

    add(type, at) {
      const now = blocks();
      const spec = BLOCKS[type];
      if (now.length >= MAX_BLOCKS || (!spec.repeat && now.some((b) => b.type === type))) return false;
      const block = spec.create();
      const spot = at ? { x: Math.max(0, Math.min(at.x, COLS - block.w)), y: at.y } : firstFree(now, block);
      let id = newId();
      while (now.some((b) => b.id === id)) id = newId();
      const next = spot && place(now, { ...block, ...spot, id } as Block);
      if (!next) return false;
      tried = null;
      setBlocks(next, { selected: id });
      return true;
    },

    move(id, to) {
      const now = blocks();
      const block = now.find((b) => b.id === id);
      if (!block) return false;
      const moved = { ...block, ...to };
      const look = BLOCKS[block.type].looks.find((l) => l.name === block.look)!;
      const next = moved.w >= look.minW && moved.h >= look.minH ? place(now, moved) : null;
      if (!next) return false;
      tried = null;
      setBlocks(next);
      return true;
    },

    update(id, values) {
      tried = null;
      setBlocks(blocks().map((b) => (b.id === id ? ({ ...b, ...clean(values) } as Block) : b)));
    },

    setLook(id, name) {
      const from = tried?.id === id ? tried.blocks : blocks();
      const block = from.find((b) => b.id === id);
      const look = block && BLOCKS[block.type].looks.find((l) => l.name === name);
      if (!look) return false;
      const { w, h } = look;
      const next = block.look === name ? from : place(from, { ...block, look: name, w, h, x: Math.min(block.x, COLS - w) });
      if (!next) return false;
      tried = { id, blocks: from };
      setBlocks(next);
      return true;
    },

    setStyle(part, values) {
      const { [part]: now, ...rest } = get().content.layout;
      const style = withStyle(now, values);
      change({ layout: { ...rest, ...(style && { [part]: style }) } });
    },

    setTheme: (look) => change({ layout: { v: 1, blocks: blocks(), ...look } }),

    remove(id) {
      tried = null;
      setBlocks(
        blocks().filter((b) => b.id !== id),
        { selected: null },
      );
    },

    keepPictures(known) {
      const { content, published } = get();
      tried = null;
      // The server gives viewers the published one without them too.
      change({ layout: onlyFiles(content.layout, known) }, { published: { ...published, layout: onlyFiles(published.layout, known) } });
    },

    discard() {
      tried = null;
      change(get().published, { selected: null });
    },

    async publish() {
      const { partnerId, base, content, outdated } = get();
      if (partnerId === null || outdated || blerpNameOf(content.blerpName) === undefined || content.layout.blocks.some(blockProblem))
        return "error";
      if (new TextEncoder().encode(JSON.stringify(content.layout)).length > MAX_BYTES) return "too_big";
      try {
        const saved = await call<{ at: string; by: string }>("partners_layout_save", { body: { partnerId, base, ...content } });
        // The same channel opened again and published since: this answer is an old one.
        if (get().partnerId === partnerId && get().base !== base) return "ok";
        if (get().partnerId !== partnerId) {
          // Another channel is open by now: only the draft on disk is left to tidy up, with any change made after the click.
          const left = await readPersisted(keyOf(partnerId), StoredSchema).catch(() => undefined);
          const done = !left || plain(left) === plain({ base, ...content });
          if (done || left.base === base) await writePersisted(keyOf(partnerId), done ? null : { ...left, base: saved.at }).catch(() => {});
          return "ok";
        }
        set({ base: saved.at, by: saved.by, published: content, conflict: null });
        writeSoon();
        return "ok";
      } catch (error) {
        if (!(error instanceof KickError && error.status === 409)) return refused(error);
        const now = await ask().catch(() => null);
        if (get().partnerId === partnerId && get().base === base) set({ conflict: { by: now?.by ?? null, at: now?.at ?? null } });
        return "changed";
      }
    },

    async resolve(choice) {
      const { partnerId, base } = get();
      let server: DashboardAnswer;
      try {
        server = await ask();
      } catch (error) {
        return refused(error);
      }
      if (get().partnerId !== partnerId || get().base !== base) return "error";
      useMedia.setState({ items: server.media ?? [] });
      const published = contentOf(server);
      const outdated = isOutdated(server);
      if (outdated && choice === "mine") {
        // The draft keeps its old base, so that after an update the conflict is still there.
        await flushDraft();
        set({ outdated });
        return "error";
      }
      set({ base: server.at, by: server.by, published, conflict: null, outdated });
      if (choice === "mine") {
        writeSoon();
        return get().publish();
      }
      tried = null;
      set({ content: published, selected: null });
      writeSoon();
      return "ok";
    },
  };
});
