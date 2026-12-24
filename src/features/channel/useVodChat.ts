import { useEffect, useMemo, useState } from "react";
import type { ReplayClock } from "@/features/player/replayClock";
import type { ChatMessage } from "@/kick/types";
import { getChatHistoryAt } from "@/kick/unofficial/chatHistory";

/** Chat is read in slots this long, each starting on a multiple of it: that is how Kick serves a recording's chat. */
export const SLOT_MS = 5_000;
/** Slots kept in front of the playhead, so chat is there before the video gets to it. */
const AHEAD_SLOTS = 2;
/** Slots read behind the playhead, so a seek lands on chat that already has some talk above it. */
const BEHIND_SLOTS = 3;
/** A slot that failed (a busy Kick answers 429 now and then), or takes this long to arrive, is asked for again. */
const RETRY_MS = 3_000;
const MAX_SHOWN = 150;
/** A slot this long past its end has all its chat (the PC's clock may be a few seconds off). */
const SETTLED_AFTER_MS = 15_000;
/** How often a slot still being written is read again. */
const REREAD_MS = 10_000;

/** The messages of the slot that starts at `slotMs` (wall clock), oldest first. */
export type SlotLoader = (slotMs: number) => Promise<ChatMessage[]>;

/** Kick's chat of a recording or a rewound live stream; null until the channel is known. */
export function useKickSlots(channelId: number | undefined): SlotLoader | null {
  return useMemo(() => (channelId === undefined ? null : (slot) => getChatHistoryAt(channelId, slot)), [channelId]);
}

/**
 * The chat as it was at the video's position: the messages of the last few seconds, following play, pause and seeks.
 * `wallAt` gives the wall clock (ms) of the frame on screen, or null while unknown: a recording's start plus its time, or a
 * rewound live stream's frame time. Read only; slots are fetched ahead. Another `load` starts the chat over.
 */
export function useVodChat(load: SlotLoader | null, wallAt: (() => number | null) | null, clock: ReplayClock | null): ChatMessage[] {
  const [shown, setShown] = useState<ChatMessage[]>([]);

  useEffect(() => {
    setShown([]);
    if (!clock || !load || !wallAt) return;
    return followChatReplay(load, wallAt, clock, setShown);
  }, [load, wallAt, clock]);

  return shown;
}

/** What `useVodChat` follows: a `<video>` (`videoClock`) or a live player's engine, which may have none (`engineClock`). */
export function followChatReplay(
  load: SlotLoader,
  wallAt: () => number | null,
  clock: ReplayClock,
  setShown: (messages: ChatMessage[]) => void,
): () => void {
  const slots = new Map<number, ChatMessage[]>();
  const asked = new Map<number, number>();
  let disposed = false;
  const settled = new Set<number>();

  const wanted = (slot: number) => {
    // A slot not begun yet has nothing; one still being written is read again now and then, not on every retry tick.
    if (settled.has(slot) || slot > Date.now()) return;
    if (Date.now() - (asked.get(slot) ?? 0) < (slots.has(slot) ? REREAD_MS : RETRY_MS)) return;
    asked.set(slot, Date.now());
    load(slot).then(
      (messages) => {
        if (disposed) return;
        slots.set(slot, messages);
        // A rewound live stream reaches slots still being written: those are read again until they're well over.
        if (slot + SLOT_MS + SETTLED_AFTER_MS < Date.now()) settled.add(slot);
        update();
      },
      () => undefined,
    );
  };

  let lastWall = 0;
  let list: ChatMessage[] = [];
  const update = () => {
    const wall = wallAt();
    if (wall === null) return;
    const here = Math.floor(wall / SLOT_MS) * SLOT_MS;
    // Keep a generous ±2.5 min window around the playhead so multi-hour VODs/rewinds stay bounded in memory.
    if (slots.size > 64) {
      const keepRadius = 30 * SLOT_MS;
      for (const slot of slots.keys()) {
        if (Math.abs(slot - here) > keepRadius) {
          slots.delete(slot);
          asked.delete(slot);
          settled.delete(slot);
        }
      }
    }
    // Faster playback eats through slots faster, so reach further ahead.
    const ahead = Math.ceil(AHEAD_SLOTS * Math.max(1, clock.rate));
    for (let i = -BEHIND_SLOTS; i <= ahead; i += 1) wanted(here + i * SLOT_MS);
    // Play adds to the chat; a seek, or a gap too wide to have been watched, starts it over from the seek's spot.
    const jumped = wall < lastWall || wall - lastWall > BEHIND_SLOTS * SLOT_MS;
    lastWall = wall;
    const before = jumped ? [] : list;
    const seen = new Set(before.map((m) => m.id));
    const added: ChatMessage[] = [];
    for (let slot = here - BEHIND_SLOTS * SLOT_MS; slot <= here; slot += SLOT_MS) {
      for (const message of slots.get(slot) ?? []) {
        if (message.createdAt <= wall && !seen.has(message.id)) {
          seen.add(message.id);
          added.push(message);
        }
      }
    }
    if (added.length === 0 && !jumped) return;
    // A slot that arrives late can hold messages older than the ones shown: keep them in time order.
    list = [...before, ...added].sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_SHOWN);
    setShown(list);
  };

  const off = clock.onTime(update);
  update();
  return () => {
    disposed = true;
    off();
  };
}
