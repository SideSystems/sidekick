/**
 * Emotes from every source the chat understands, in one source-agnostic shape:
 * Kick's own (channel/sub sets, Global, Emojis, Collectibles), 7TV, and BTTV and FFZ on Twitch.
 *
 * Kick emotes travel in messages as `[emote:id:name]` tokens. 7TV
 * emotes are plain words that clients with the extension render as images —
 * so this app renders them too, and sends them as words.
 */
import type { Platform } from "@/lib/channelKey";
import type { MessagePart } from "./types";

export type EmoteSource = "kick" | "7tv-channel" | "7tv-global" | "7tv-personal" | "twitch" | "bttv" | "ffz";

export interface Emote {
  name: string;
  /** Chat-size image (~28px). */
  url: string;
  /** Large image for tooltips. */
  previewUrl: string;
  source: EmoteSource;
  /** 7TV: overlays the emote before it instead of taking its own place. */
  zeroWidth: boolean;
  /** Kick emote id (sent as a token); null for other sources. */
  kickId: number | null;
  /** Sub-only Kick emote the viewer can't use. */
  locked: boolean;
}

export interface EmoteSet {
  id: string;
  label: string;
  source: EmoteSource;
  /** Channel avatar for a channel's set; null for global sets. */
  iconUrl: string | null;
  emotes: Emote[];
  /** The source's own id for the set (7TV), for live updates. */
  remoteId?: string;
}

export const SOURCE_LABELS: Record<EmoteSource, string> = {
  kick: "Kick",
  "7tv-channel": "7TV · Channel",
  "7tv-global": "7TV · Global",
  "7tv-personal": "7TV · Personal",
  twitch: "Twitch",
  bttv: "BTTV",
  ffz: "FFZ",
};

export interface EmoteCatalog {
  /** In picker order. */
  sets: EmoteSet[];
  /** Word → emote for rendering plain text (7TV; channel beats global; on Twitch also BTTV, FFZ and the viewer's own emotes). */
  words: ReadonlyMap<string, Emote>;
  /** Name → usable Kick emote, for turning typed names into tokens on send. */
  kick: ReadonlyMap<string, Emote>;
  /** Every usable emote once, for search and autocomplete. */
  usable: readonly Emote[];
}

export const EMPTY_CATALOG: EmoteCatalog = { sets: [], words: new Map(), kick: new Map(), usable: [] };

/** Word lookup priority: a channel's own emotes shadow global ones of the same name. */
const WORD_PRIORITY: EmoteSource[] = ["7tv-channel", "7tv-global", "bttv", "ffz", "twitch"];

/** The `words` of Twitch chats: Kick emotes learned from other chats don't exist there. */
const twitchWords = new WeakSet<ReadonlyMap<string, Emote>>();

/** `words` with more emotes on top, for the same chat. */
export function withEmotes(words: ReadonlyMap<string, Emote>, emotes: readonly Emote[]): ReadonlyMap<string, Emote> {
  const merged = new Map(words);
  for (const emote of emotes) merged.set(emote.name, emote);
  if (twitchWords.has(words)) twitchWords.add(merged);
  return merged;
}

export function buildCatalog(sets: readonly EmoteSet[], platform: Platform = "kick"): EmoteCatalog {
  const words = new Map<string, Emote>();
  if (platform === "twitch") twitchWords.add(words);
  for (const source of WORD_PRIORITY) {
    for (const set of sets) {
      if (set.source !== source) continue;
      for (const emote of set.emotes) if (!words.has(emote.name)) words.set(emote.name, emote);
    }
  }
  const kick = new Map<string, Emote>();
  for (const set of sets) {
    if (set.source !== "kick") continue;
    for (const emote of set.emotes) if (!emote.locked && !kick.has(emote.name)) kick.set(emote.name, emote);
  }
  // A Kick emote typed as plain text also shows as the emote: the website's editor turns a name into a token only
  // once a space follows it, so a name that ends a message arrives as text. 7TV names keep priority.
  for (const [name, emote] of kick) if (!words.has(name)) words.set(name, emote);
  const seen = new Set<string>();
  const usable: Emote[] = [];
  for (const emote of [...kick.values(), ...words.values()]) {
    if (seen.has(emote.name)) continue;
    seen.add(emote.name);
    usable.push(emote);
  }
  return { sets: [...sets], words, kick, usable };
}

/**
 * Characters that show nothing: the "tag" characters (U+E0000 to U+E007F) that 7TV puts in front of a repeated word so Kick does not
 * drop the message as a duplicate, and zero-width spaces. They stick to the word (they are not whitespace), so a lookup ignores them.
 */
const INVISIBLE = /[\u{E0000}-\u{E007F}\u200B-\u200D\u2060\uFEFF]/gu;

function withoutInvisible(word: string): string {
  return word.replace(INVISIBLE, "");
}

/** What a word is looked up in: the catalog's `words`, or that with more emotes layered on. */
export interface WordLookup {
  readonly size: number;
  get(name: string): Emote | undefined;
}

/** A rendered piece of a message: text, an emote, or a stack (zero-width emotes over a base). */
export type RenderPart = { type: "text"; text: string } | { type: "emote"; emotes: Emote[] };

/**
 * Splits text into words and emotes. A zero-width emote stacks onto the emote
 * before it (ignoring the space between), like 7TV clients do.
 */
export function tokenizeText(text: string, words: WordLookup, parts: RenderPart[] = []): RenderPart[] {
  const pushText = (value: string) => {
    if (!value) return;
    const last = parts[parts.length - 1];
    if (last?.type === "text") last.text += value;
    else parts.push({ type: "text", text: value });
  };
  if (words.size === 0) {
    pushText(text);
    return parts;
  }
  for (const piece of text.split(/(\s+)/)) {
    const emote = words.get(withoutInvisible(piece));
    if (!emote) {
      pushText(piece);
      continue;
    }
    if (emote.zeroWidth) {
      // The base is the last emote, possibly behind whitespace only.
      let i = parts.length - 1;
      const trailing = parts[i];
      if (trailing?.type === "text" && !trailing.text.trim()) i -= 1;
      const base = parts[i];
      if (base?.type === "emote") {
        base.emotes.push(emote);
        parts.length = i + 1;
        continue;
      }
    }
    parts.push({ type: "emote", emotes: [emote] });
  }
  return parts;
}

/**
 * A whole message for display: its Kick emote tokens (already parsed) and the
 * words of its text, so a zero-width 7TV emote can stack on a Kick emote too.
 */
/** Kick emotes seen as tokens so far, by name: the same name typed as plain text later is that emote too. Bounded, oldest first out. */
const LEARNED_CAP = 500;
const learned = new Map<string, Emote>();
let learnedVersion = 0;
const renderCache = new WeakMap<readonly MessagePart[], { words: ReadonlyMap<string, Emote>; version: number; result: RenderPart[] }>();

/** Collectibles are owned per user: typed by someone who lacks one, the name stays plain text (as on kick.com), so it is never learned. */
const COLLECTIBLE_NAME = /^collectibles/i;

function learn(emote: Emote): void {
  // Twitch chats render here too, and Twitch marks its emotes in every message: learned, its ":D" would turn up in Kick chats.
  if (emote.source !== "kick" || COLLECTIBLE_NAME.test(emote.name)) return;
  if (learned.get(emote.name)?.url === emote.url) return;
  learned.delete(emote.name);
  learned.set(emote.name, emote);
  if (learned.size > LEARNED_CAP) learned.delete(learned.keys().next().value as string);
  learnedVersion++;
}

/**
 * A whole message for display: its Kick emote tokens (already parsed) and the words of its text, so a zero-width 7TV emote
 * can stack on a Kick emote too. A name that Kick sent as an emote token turns up as plain text as well when the sender's
 * editor did not convert it (the last word of a message, say): the catalog does not know such an emote (another channel's,
 * perhaps), but the token has shown its picture, so the text is shown as that emote.
 */
export function renderMessage(parts: readonly MessagePart[], words: ReadonlyMap<string, Emote>): RenderPart[] {
  for (const part of parts) {
    if (part.type === "emote") learn(tokenEmote(part));
  }
  const cached = renderCache.get(parts);
  if (cached && cached.words === words && cached.version === learnedVersion) return cached.result;
  const out: RenderPart[] = [];
  const lookup: WordLookup =
    learned.size === 0 || twitchWords.has(words)
      ? words
      : { size: words.size + learned.size, get: (name) => words.get(name) ?? learned.get(name) };
  for (const part of parts) {
    if (part.type === "text") tokenizeText(part.text, lookup, out);
    else out.push({ type: "emote", emotes: [tokenEmote(part)] });
  }
  renderCache.set(parts, { words, version: learnedVersion, result: out });
  return out;
}

function tokenEmote(part: { name: string; url: string }): Emote {
  const source = part.url.startsWith("https://static-cdn.jtvnw.net/") ? "twitch" : "kick";
  return { name: part.name, url: part.url, previewUrl: part.url, source, zeroWidth: false, kickId: null, locked: false };
}

/** Whether a message mentions `username` (as @name or the bare name), case-insensitively. */
export function mentions(parts: readonly MessagePart[], username: string): boolean {
  const name = username.toLowerCase();
  if (!name) return false;
  return parts.some(
    (part) =>
      part.type === "text" &&
      part.text
        .toLowerCase()
        .split(/[^\w@]+/)
        .some((word) => word === name || word === `@${name}`),
  );
}

/** A message that gets `username`'s attention: it mentions them, or replies to one of their messages. */
export function addressesUser(message: { parts: readonly MessagePart[]; replyTo: { username: string } | null }, username: string): boolean {
  if (!username) return false;
  return message.replyTo?.username.toLowerCase() === username.toLowerCase() || mentions(message.parts, username);
}

/** Turns typed Kick emote names into `[emote:id:name]` tokens; everything else is sent as typed. */
export function encodeKickEmotes(text: string, kick: ReadonlyMap<string, Emote>): string {
  if (kick.size === 0) return text;
  return text
    .split(/(\s+)/)
    .map((piece) => {
      const emote = kick.get(piece);
      return emote?.kickId != null ? `[emote:${emote.kickId}:${emote.name}]` : piece;
    })
    .join("");
}

/** Emotes whose name contains the query, best matches first (prefix, then shorter names). */
/** With `prefixOnly`, only names starting with the query (typing a bare word in chat). */
export function searchEmotes(emotes: readonly Emote[], query: string, limit = Infinity, prefixOnly = false): Emote[] {
  const q = query.toLowerCase();
  if (!q) return emotes.slice(0, limit);
  const scored: [number, Emote][] = [];
  for (const emote of emotes) {
    const name = emote.name.toLowerCase();
    const index = name.indexOf(q);
    if (index < 0 || (prefixOnly && index !== 0)) continue;
    const score = (index === 0 ? 0 : 1000) + (emote.name.startsWith(query) ? 0 : 100) + name.length;
    scored.push([score, emote]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map(([, emote]) => emote);
}

export function emoteKey(emote: Pick<Emote, "source" | "name">): string {
  return `${emote.source}:${emote.name}`;
}
