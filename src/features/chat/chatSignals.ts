import type { Emote, RenderPart } from "@/kick/emotes";
import type { MessagePart } from "@/kick/types";

const highlightSetCache = new WeakMap<readonly string[], Set<string>>();

/** Whether the message contains one of `words` as a whole word, case-insensitively. */
export function containsHighlight(parts: readonly MessagePart[], words: readonly string[]): boolean {
  if (words.length === 0) return false;
  let wanted = highlightSetCache.get(words);
  if (!wanted) {
    wanted = new Set(words.map((w) => w.toLowerCase()));
    highlightSetCache.set(words, wanted);
  }
  for (const part of parts) {
    if (part.type !== "text") continue;
    for (const w of part.text.toLowerCase().split(/[^\p{L}\p{N}_@]+/u)) {
      if (wanted.has(w)) return true;
    }
  }
  return false;
}

/** The emote a message consists of (possibly repeated), or null if it has anything else. */
export function singleEmote(content: readonly RenderPart[]): Emote | null {
  let found: Emote | null = null;
  for (const part of content) {
    if (part.type === "text") {
      if (part.text.trim()) return null;
      continue;
    }
    const base = part.emotes[0];
    if (!base) continue;
    if (found && found.name !== base.name) return null;
    found = base;
  }
  return found;
}

export interface Combo {
  emote: Emote;
  /** Distinct people who sent it in this run. */
  count: number;
}

/** A combo ends after this long without a new counted message. */
export const COMBO_TIMEOUT_MS = 6_000;
/** Shown from this many distinct senders. */
export const COMBO_MIN = 3;

/**
 * Counts how many different people in a row sent the same single emote. A
 * message that's anything else doesn't break the run (chat interleaves), but
 * a different single emote starts a new one, and silence ends it.
 */
export class ComboTracker {
  private emote: Emote | null = null;
  private authors = new Set<number>();
  private lastAt = 0;

  /** Returns the current combo after this message, or null if none is running. */
  push(emote: Emote | null, authorId: number, now: number): Combo | null {
    this.expire(now);
    if (!emote) return this.current();
    if (this.emote?.name === emote.name) {
      if (this.authors.has(authorId)) return this.current();
      this.authors.add(authorId);
    } else {
      this.emote = emote;
      this.authors = new Set([authorId]);
    }
    this.lastAt = now;
    return this.current();
  }

  expire(now: number): void {
    if (this.emote && now - this.lastAt > COMBO_TIMEOUT_MS) {
      this.emote = null;
      this.authors.clear();
    }
  }

  current(): Combo | null {
    return this.emote ? { emote: this.emote, count: this.authors.size } : null;
  }
}
