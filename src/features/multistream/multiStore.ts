import { z } from "zod";
import { create } from "zustand";
import { readPersisted, writePersisted } from "@/lib/persist";
import { useSettings } from "@/features/settings/settings";
import { isChannelKey } from "@/lib/channelKey";

/** How many streams play at once. */
export const MAX_STREAMS = 4;

export const MIN_CHAT_WIDTH = 260;
export const MAX_CHAT_WIDTH = 900;
export const DEFAULT_CHAT_WIDTH = 360;

/** Where a stream's chat sits over its picture, as shares of the tile: left edge, bottom edge (from below), width and height. */
const OverlaySchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.15).max(1),
  h: z.number().min(0.1).max(1).default(0.4),
  hidden: z.boolean().default(false),
});
export type OverlayPlace = z.infer<typeof OverlaySchema>;
export const DEFAULT_OVERLAY: OverlayPlace = { x: 0.01, y: 0.14, w: 0.6, h: 0.4, hidden: false };

/** How every overlay chat looks: the messages' background (0 none, 1 solid black), text size, how many lines, how long a message stays (s, 0 for as long as it is among the last lines) and whether the message box under the grid shows. */
const OverlayStyleSchema = z.object({
  background: z.number().min(0).max(1),
  size: z.enum(["small", "medium", "large"]),
  lines: z.number().int().min(1).max(20),
  seconds: z.number().int().min(0).max(600),
  input: z.boolean(),
});
export type OverlayStyle = z.infer<typeof OverlayStyleSchema>;
export const DEFAULT_OVERLAY_STYLE: OverlayStyle = { background: 0.65, size: "small", lines: 5, seconds: 30, input: true };

/** The shares the grid splits at: `col` and `row` in the equal layout, `focusCol` the focused stream's width in the focus layout. */
const SplitSchema = z.object({
  col: z.number().min(0.15).max(0.85),
  row: z.number().min(0.15).max(0.85),
  focusCol: z.number().min(0.3).max(0.9),
});
export type Split = z.infer<typeof SplitSchema>;
export const DEFAULT_SPLIT: Split = { col: 0.5, row: 0.5, focusCol: 0.75 };

export type MultiLayout = "grid" | "focus" | "stack";
export type ChatDock = "right" | "left" | "between" | "tile";

const MultiSchema = z.object({
  /** Channel keys (a Kick channel's is its lowercase slug, so older saves still read), in the order they sit in the grid. */
  slugs: z.array(z.string().refine(isChannelKey)).max(MAX_STREAMS),
  /** `grid`: equal cells. `focus`: focused stream big, others beside it. `stack`: streams stacked vertically one under another. */
  layout: z.enum(["grid", "focus", "stack"]),
  /** The stream that is big in `focus` layout and the one that plays in `focus` sound; null when there are none. */
  focus: z.string().nullable(),
  /** `focus`: only the focused stream plays. `mix`: every stream plays, each at the volume set in its own player. */
  audio: z.enum(["focus", "mix"]),
  /** Each stream's own volume (0–1) and mute: the settings of its player, not the app's. */
  volumes: z.record(z.string(), z.number().min(0).max(1)),
  muted: z.record(z.string(), z.boolean()),
  /** Each stream's quality: the choice made in its own player's menu. */
  qualities: z.record(z.string(), z.union([z.literal("auto"), z.number().int().positive()])).default({}),
  /** `tabs`: a chat beside/between the videos with a tab for each stream. `overlay`: each stream's messages over its own picture. */
  chat: z.enum(["tabs", "overlay"]),
  /** Where the docked `tabs` chat sits relative to the streams: right, left, between streams, or in the 4th tile of a 3-stream grid. */
  chatDock: z.enum(["right", "left", "between", "tile"]).default("right"),
  /** The stream the message box writes to. */
  target: z.string().nullable(),
  /** Width of the chat beside the video in `tabs` chat, in px; the viewer drags it. */
  chatWidth: z.number().min(MIN_CHAT_WIDTH).max(MAX_CHAT_WIDTH).default(DEFAULT_CHAT_WIDTH),
  /** The chat beside the video (`tabs`) is put away; a button where it was brings it back. */
  chatHidden: z.boolean().default(false),
  /** The multistream's toolbar is put away; a button over the top of the streams brings it back. */
  toolbarHidden: z.boolean().default(false),
  /** Each stream's overlay chat: where the viewer dragged it, how wide, and whether it is hidden. */
  overlays: z.record(z.string(), OverlaySchema).default({}),
  split: SplitSchema.default(DEFAULT_SPLIT),
  overlayStyle: OverlayStyleSchema.default(DEFAULT_OVERLAY_STYLE),
});

export type MultiState = z.infer<typeof MultiSchema>;

const STORAGE_KEY = "multistream";

export const useMulti = create<MultiState>(() => ({
  slugs: [],
  layout: "grid",
  focus: null,
  audio: "focus",
  volumes: {},
  muted: {},
  chat: "tabs",
  chatDock: "right",
  target: null,
  chatWidth: DEFAULT_CHAT_WIDTH,
  qualities: {},
  chatHidden: false,
  toolbarHidden: false,
  overlays: {},
  split: DEFAULT_SPLIT,
  overlayStyle: DEFAULT_OVERLAY_STYLE,
}));

let loaded = false;

/** Reads the saved layout once; the streams themselves come back too (an ended one shows as offline). */
export async function loadMulti(): Promise<void> {
  if (loaded) return;
  loaded = true;
  const stored = await readPersisted(STORAGE_KEY, MultiSchema).catch(() => undefined);
  // Added before the read came back: keep what the viewer already did.
  if (stored && useMulti.getState().slugs.length === 0) useMulti.setState(stored);
}

function update(next: Partial<MultiState>): void {
  const merged = { ...useMulti.getState(), ...next };
  // Focus and target always name a stream that is there.
  const focus = merged.focus && merged.slugs.includes(merged.focus) ? merged.focus : (merged.slugs[0] ?? null);
  const target = merged.target && merged.slugs.includes(merged.target) ? merged.target : focus;
  const state = { ...merged, focus, target };
  useMulti.setState(state);
  void writePersisted(STORAGE_KEY, state);
}

/** Adds a stream; false if it is already there, the slug is not a channel name or the four places are taken. */
export function addStream(slug: string): boolean {
  const name = slug.trim().toLowerCase();
  const { slugs, focus } = useMulti.getState();
  if (!isChannelKey(name) || slugs.includes(name) || slugs.length >= MAX_STREAMS) return false;
  // A new player starts at the volume and quality the app is set to.
  const { volumes, qualities } = useMulti.getState();
  const app = useSettings.getState();
  update({
    slugs: [...slugs, name],
    focus: focus ?? name,
    volumes: { ...volumes, [name]: app.volume },
    qualities: { ...qualities, [name]: app.quality },
  });
  return true;
}

/** A new multistream of just these channels (the first is the focus); the layout, sound and chat settings stay. */
export function startMulti(keys: readonly string[]): void {
  update({ slugs: [], focus: null, target: null });
  for (const key of keys) addStream(key);
}

/**
 * Swaps two streams' places. In `focus` layout the big place belongs to the focus, so a stream dropped on it (or the focused one
 * dragged away) takes the focus with the place.
 */
export function swapStreams(a: string, b: string): void {
  const { slugs, layout, focus } = useMulti.getState();
  const i = slugs.indexOf(a);
  const j = slugs.indexOf(b);
  if (i < 0 || j < 0 || i === j) return;
  const next = [...slugs];
  [next[i], next[j]] = [next[j]!, next[i]!];
  if (layout === "focus" && (focus === a || focus === b)) {
    const moved = focus === a ? b : a;
    update({ slugs: next, focus: moved, target: moved });
  } else {
    update({ slugs: next });
  }
}

export function removeStream(slug: string): void {
  update({ slugs: useMulti.getState().slugs.filter((s) => s !== slug) });
}

export function setFocus(slug: string): void {
  update({ focus: slug, target: slug });
}

/** The streams in display order: in `focus` layout the focused one goes first. */
export function displayOrder(slugs: readonly string[], layout: MultiState["layout"], focus: string | null): string[] {
  return layout === "focus" && focus && slugs.includes(focus) ? [focus, ...slugs.filter((s) => s !== focus)] : [...slugs];
}

export function setLayout(layout: MultiState["layout"]): void {
  update({ layout });
}

export function setChatDock(chatDock: ChatDock): void {
  update({ chatDock });
}

export function setAudio(audio: MultiState["audio"]): void {
  update({ audio });
}

export function setChat(chat: MultiState["chat"]): void {
  update({ chat });
}

export function setQuality(slug: string, quality: MultiState["qualities"][string]): void {
  update({ qualities: { ...useMulti.getState().qualities, [slug]: quality } });
}

export function setChatWidth(chatWidth: number): void {
  update({ chatWidth: Math.round(Math.min(MAX_CHAT_WIDTH, Math.max(MIN_CHAT_WIDTH, chatWidth))) });
}

export function setToolbarHidden(toolbarHidden: boolean): void {
  update({ toolbarHidden });
}

export function setChatHidden(chatHidden: boolean): void {
  update({ chatHidden });
}

export function overlayOf(state: Pick<MultiState, "overlays">, slug: string): OverlayPlace {
  return state.overlays[slug] ?? DEFAULT_OVERLAY;
}

/** Moves, resizes, hides or shows one stream's overlay chat; it always stays inside its tile. */
export function setOverlay(slug: string, next: Partial<OverlayPlace>): void {
  const state = useMulti.getState();
  const merged = { ...overlayOf(state, slug), ...next };
  const w = clamp(merged.w, 0.15, 1);
  const h = clamp(merged.h, 0.1, 1);
  update({ overlays: { ...state.overlays, [slug]: { ...merged, w, h, x: clamp(merged.x, 0, 1 - w), y: clamp(merged.y, 0, 1 - h) } } });
}

export function setOverlayStyle(next: Partial<OverlayStyle>): void {
  update({ overlayStyle: { ...useMulti.getState().overlayStyle, ...next } });
}

export function setSplit(next: Partial<Split>): void {
  const merged = { ...useMulti.getState().split, ...next };
  update({ split: { col: clamp(merged.col, 0.15, 0.85), row: clamp(merged.row, 0.15, 0.85), focusCol: clamp(merged.focusCol, 0.3, 0.9) } });
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function setTarget(target: string): void {
  update({ target });
}

/** The volume and mute of one player. */
export function setVolume(slug: string, volume: number, muted: boolean): void {
  const state = useMulti.getState();
  update({ volumes: { ...state.volumes, [slug]: Math.min(1, Math.max(0, volume)) }, muted: { ...state.muted, [slug]: muted } });
}

/** What a player's volume control shows and what it plays at. In `focus` sound a stream that is not the focus is silent. */
export function streamSound(
  state: Pick<MultiState, "audio" | "focus" | "volumes" | "muted">,
  slug: string,
): { volume: number; muted: boolean } {
  const silenced = state.audio === "focus" && state.focus !== slug;
  return { volume: state.volumes[slug] ?? 1, muted: silenced || (state.muted[slug] ?? false) };
}
