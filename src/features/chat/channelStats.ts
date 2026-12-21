import { renderMessage, type Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { ComboTracker, singleEmote, type Combo } from "./chatSignals";

export const CHATTER_WINDOW_MS = 5 * 60_000;
const MAX_CHATTERS = 25_000;
const MAX_RECENT = 20_000;
const MAX_EMOTES = 2_000;
const RECENT_SWEEP_MS = 30_000;

export interface StatsSnapshot {
  startedAt: number;
  messages: number;
  /** Emotes used in all messages (a message with three counts three). */
  emoteUses: number;
  chatters: number;
  bestCombo: Combo | null;
  top: Array<{ emote: Emote; count: number }>;
}

/**
 * What chat has been up to since the channel was opened. Fed live messages only; nothing is stored.
 */
export class ChannelStats {
  readonly startedAt: number;
  private messages = 0;
  private emoteUses = 0;
  private readonly chatters = new Set<string>();
  /** Last message time per chatter, for the rolling "chatting now" count. Live and history both feed it. */
  private readonly recent = new Map<string, number>();
  private lastRecentSweep = 0;
  private readonly emotes = new Map<string, { emote: Emote; count: number }>();
  private readonly combos = new ComboTracker();
  private bestCombo: Combo | null = null;

  constructor(now = Date.now()) {
    this.startedAt = now;
  }

  ingest(message: ChatMessage, words: ReadonlyMap<string, Emote>, now = Date.now()): void {
    this.messages += 1;
    if (this.chatters.size < MAX_CHATTERS) {
      this.chatters.add(message.sender.username.toLowerCase());
    }
    const content = renderMessage(message.parts, words);
    for (const part of content) {
      if (part.type !== "emote") continue;
      for (const emote of part.emotes) {
        this.emoteUses += 1;
        const stat = this.emotes.get(emote.name);
        if (stat) stat.count += 1;
        else {
          if (this.emotes.size >= MAX_EMOTES) this.pruneEmotes();
          this.emotes.set(emote.name, { emote, count: 1 });
        }
      }
    }
    const combo = this.combos.push(singleEmote(content), message.sender.id, now);
    if (combo && combo.count > (this.bestCombo?.count ?? 1)) this.bestCombo = { ...combo };
  }

  private pruneEmotes(): void {
    // Drop single-use emotes first so the top-N leaderboard stays exact in bounded memory.
    for (const [name, stat] of this.emotes) {
      if (stat.count <= 1) this.emotes.delete(name);
      if (this.emotes.size < MAX_EMOTES * 0.75) return;
    }
    // If still full, drop lowest-count half.
    const ranked = [...this.emotes.entries()].sort((a, b) => a[1].count - b[1].count);
    const drop = Math.ceil(ranked.length / 2);
    for (let i = 0; i < drop; i++) this.emotes.delete(ranked[i]![0]);
  }

  /** Notes who spoke inside the window. `messages` is time-ordered, so the walk stops at the first one too old. */
  noteRecent(messages: readonly ChatMessage[], now = Date.now()): void {
    const cutoff = now - CHATTER_WINDOW_MS;
    // Periodically sweep expired entries here too (chattersNow() may never be called while Kick's chatter API succeeds).
    if (this.recent.size > 500 && now - this.lastRecentSweep >= RECENT_SWEEP_MS) {
      this.lastRecentSweep = now;
      for (const [name, at] of this.recent) if (at < cutoff) this.recent.delete(name);
    }
    // shortcut: a message out of order by clock skew can end the walk early, rare and harmless.
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m || m.createdAt < cutoff) break;
      const name = m.sender.username.toLowerCase();
      if ((this.recent.get(name) ?? 0) < m.createdAt) {
        if (this.recent.size >= MAX_RECENT && !this.recent.has(name)) {
          const oldest = this.recent.keys().next().value;
          if (oldest !== undefined) this.recent.delete(oldest);
        }
        this.recent.set(name, m.createdAt);
      }
    }
  }

  /** Distinct people who wrote in the last CHATTER_WINDOW_MS. */
  chattersNow(now = Date.now()): number {
    const cutoff = now - CHATTER_WINDOW_MS;
    for (const [name, at] of this.recent) if (at < cutoff) this.recent.delete(name);
    return this.recent.size;
  }

  snapshot(limit = 15): StatsSnapshot {
    const top = [...this.emotes.values()]
      .sort((a, b) => b.count - a.count || a.emote.name.localeCompare(b.emote.name))
      .slice(0, limit)
      .map((s) => ({ ...s }));
    return {
      startedAt: this.startedAt,
      messages: this.messages,
      emoteUses: this.emoteUses,
      chatters: this.chatters.size,
      bestCombo: this.bestCombo,
      top,
    };
  }
}
