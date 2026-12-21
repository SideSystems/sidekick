import { useEffect } from "react";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { useKickSession } from "@/features/auth/kickSession";

/**
 * Watching counts on Kick (channel points, the daily reward, drops) while a live stream plays. In the multistream every playing stream
 * counts, so the players say which of them are playing and this tells the app's native side the whole set.
 */
const useWatching = create<{ slugs: readonly string[] }>(() => ({ slugs: [] }));

/** A player reports that its stream is live and playing, or that it no longer is. */
export function reportWatching(slug: string, watching: boolean): void {
  useWatching.setState((s) => {
    const has = s.slugs.includes(slug);
    if (watching === has) return s;
    return { slugs: watching ? [...s.slugs, slug].sort() : s.slugs.filter((x) => x !== slug) };
  });
}

/** Keeps the native tracking in step with the players, and stops it when the multistream is left. */
export function useTrackWatching(): void {
  const session = useKickSession((s) => s.status);
  const slugs = useWatching((s) => s.slugs);
  useEffect(() => {
    if (session === "connected") void call("watch_tracking_set", { slugs: [...slugs] }).catch(() => undefined);
  }, [session, slugs]);
  useEffect(() => () => void call("watch_tracking_set", { slugs: [] }).catch(() => undefined), []);
}
