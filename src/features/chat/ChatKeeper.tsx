import { lazy, Suspense } from "react";
import { usePlayerDock } from "@/features/player/miniPlayer";
import type { ChatBuffer } from "./chatBuffer";
import { useKeptChats, useKeptMentionsStore } from "./chatKeeperStore";

const ChatKeeperWorker = lazy(() => import("./ChatKeeperWorker").then((m) => ({ default: m.ChatKeeperWorker })));

/** The kept chat's buffer for `slug`, or `null` while it isn't ready or isn't kept. */
export function useKeptBuffer(slug: string): ChatBuffer | null {
  return useKeptChats((s) => s.buffers[slug] ?? null);
}

export function useKeptMentions(slug: string | null): number {
  return useKeptMentionsStore((s) => (slug ? (s.counts[slug] ?? 0) : 0));
}

/**
 * Holds the chat's socket and messages for each channel a player is on, so leaving the page for the mini player or another panel
 * doesn't close the chat, and coming back shows it at once instead of connecting and loading the history again.
 * The worker chunk is loaded lazily on first channel open so Home boot never pulls the chat engine.
 */
export function ChatKeeper() {
  const slug = usePlayerDock((s) => s.slug);
  const kept = usePlayerDock((s) => s.kept);
  const chats = slug ? [slug, ...kept.filter((k) => k !== slug)] : kept;
  if (chats.length === 0) return null;
  return (
    <Suspense fallback={null}>
      {chats.map((k) => (
        <ChatKeeperWorker key={k} slug={k} behind={kept.includes(k)} />
      ))}
    </Suspense>
  );
}
