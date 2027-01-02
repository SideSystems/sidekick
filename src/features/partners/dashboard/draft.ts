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
import { BLOCKS, parseDraft, parseLayout, type Block, type BlockType, type Layout } from "../layout/schema";

const WRITE_MS = 400;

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
  /** Only for the partner. */
  editors?: { kickUserId: number; slug: string; name: string; avatarUrl: string | null }[];
}

export interface Content {
  layout: Layout;
  spotifyHidden: boolean;
  blerpHidden: boolean;
  blerpName: string;
}

export type PublishResult = "ok" | "changed" | "no_access" | "error";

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
  /** The published layout has blocks this version does not know; publishing would delete them. */
  outdated: boolean;
  open(partnerId: number, server: DashboardAnswer): Promise<void>;
  select(id: string | null): void;
  set(change: Partial<Omit<Content, "layout">>): void;
  add(type: BlockType, at?: { x: number; y: number }): boolean;
  move(id: string, to: Partial<Spot>): boolean;
  update(id: string, change: object): void;
  setLook(id: string, look: string): boolean;
  remove(id: string): void;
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
const same = (a: Content, b: Content) => a === b || JSON.stringify(a) === JSON.stringify(b);

function contentOf(server: DashboardAnswer): Content {
  return {
    layout: parseLayout(server.layout) ?? EMPTY.layout,
    spotifyHidden: server.spotifyHidden,
    blerpHidden: server.blerpHidden,
    blerpName: server.blerpName ?? "",
  };
}

const isOutdated = (server: DashboardAnswer) => {
  const blocks = (server.layout as { blocks?: unknown[] } | null)?.blocks;
  return !!blocks && blocks.length !== (parseLayout(server.layout)?.blocks.length ?? 0);
};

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

const newId = () => Math.random().toString(36).slice(2, 10) || "b";

export const useDraft = create<DraftState>()((set, get) => {
  const change = (content: Partial<Content>, more: Partial<DraftState> = {}) => {
    set({ content: { ...get().content, ...content }, ...more });
    writeSoon();
  };
  const blocks = () => get().content.layout.blocks;
  const setBlocks = (next: Block[], more?: Partial<DraftState>) => change({ layout: { v: 1, blocks: next } }, more);
  const ask = () => call<DashboardAnswer>("partners_dashboard", { kickUserId: get().partnerId });
  const refused = (error: unknown): PublishResult => (error instanceof KickError && error.status === 403 ? "no_access" : "error");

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
      const layout = stored && parseDraft(stored.layout);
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
      setBlocks(blocks().map((b) => (b.id === id ? ({ ...b, ...values } as Block) : b)));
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

    remove(id) {
      tried = null;
      setBlocks(
        blocks().filter((b) => b.id !== id),
        { selected: null },
      );
    },

    discard() {
      tried = null;
      change(get().published, { selected: null });
    },

    async publish() {
      const { partnerId, base, content, outdated } = get();
      if (partnerId === null || outdated || blerpNameOf(content.blerpName) === undefined || content.layout.blocks.some(blockProblem))
        return "error";
      try {
        const saved = await call<{ at: string; by: string }>("partners_layout_save", { body: { partnerId, base, ...content } });
        if (get().partnerId !== partnerId) {
          // Another channel is open by now: only the draft on disk is left to tidy up.
          await writePersisted(keyOf(partnerId), null).catch(() => {});
          return "ok";
        }
        set({ base: saved.at, by: saved.by, published: content, conflict: null });
        writeSoon();
        return "ok";
      } catch (error) {
        if (!(error instanceof KickError && error.status === 409)) return refused(error);
        const now = await ask().catch(() => null);
        if (get().partnerId === partnerId) set({ conflict: { by: now?.by ?? null, at: now?.at ?? null } });
        return "changed";
      }
    },

    async resolve(choice) {
      const { partnerId } = get();
      let server: DashboardAnswer;
      try {
        server = await ask();
      } catch (error) {
        return refused(error);
      }
      if (get().partnerId !== partnerId) return "error";
      const published = contentOf(server);
      set({ base: server.at, by: server.by, published, conflict: null, outdated: isOutdated(server) });
      if (choice === "mine") {
        writeSoon();
        return get().publish();
      }
      tried = null;
      change(published, { selected: null });
      return "ok";
    },
  };
});
