import { create } from "zustand";
import type { ChatBuffer } from "./chatBuffer";

/** The chats of the channels the app's players are on (in front, in the mini player, or kept by a panel behind), by channel. */
export const useKeptChats = create<{ buffers: Readonly<Record<string, ChatBuffer>> }>(() => ({ buffers: {} }));

/** Mentions of the viewer, by channel, in the chats of panels behind the one in front, since each was last in front. */
export const useKeptMentionsStore = create<{ counts: Readonly<Record<string, number>> }>(() => ({ counts: {} }));

export function registerKeptBuffer(slug: string, buffer: ChatBuffer): void {
  useKeptChats.setState((s) => ({ buffers: { ...s.buffers, [slug]: buffer } }));
}

export function unregisterKeptBuffer(slug: string): void {
  useKeptChats.setState((s) => {
    const { [slug]: _gone, ...rest } = s.buffers;
    return { buffers: rest };
  });
}

export function setKeptMentions(slug: string, count: number | ((prev: number) => number)): void {
  useKeptMentionsStore.setState((s) => {
    const prev = s.counts[slug] ?? 0;
    const next = typeof count === "function" ? count(prev) : count;
    if (prev === next) return s;
    const { [slug]: _gone, ...rest } = s.counts;
    return { counts: next > 0 ? { ...rest, [slug]: next } : rest };
  });
}
