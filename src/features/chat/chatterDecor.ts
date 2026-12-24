import { useCallback, useEffect, useSyncExternalStore } from "react";
import { channelKey, type Platform } from "@/lib/channelKey";
import { createBatchResolver } from "@/lib/batchResolver";
import { fetchSevenTvCosmetics, type SevenTvCosmetics } from "@/kick/thirdParty/sevenTvCosmetics";
import { useSettings } from "@/features/settings/settings";

/** Shared across channels for the app's lifetime: a chatter's cosmetics don't depend on the channel. */
const sevenTv = createBatchResolver(fetchSevenTvCosmetics, { batchSize: 25, intervalMs: 1_200 });

const NOOP_SUBSCRIBE = () => () => undefined;

function useResolved<V>(resolver: typeof sevenTv, key: string, enabled: boolean): V | null {
  useEffect(() => {
    if (enabled) resolver.request(key);
  }, [resolver, key, enabled]);
  const subscribe = useCallback(
    (onChange: () => void) => (enabled ? resolver.subscribeKey(key, onChange) : NOOP_SUBSCRIBE()),
    [resolver, key, enabled],
  );
  const getSnapshot = useCallback(() => (enabled ? resolver.get(key) : null), [resolver, key, enabled]);
  const value = useSyncExternalStore(subscribe, getSnapshot);
  return (value ?? null) as V | null;
}

/** Direct version for ChatList rows where settings are hoisted once at the list level (0 Zustand subscriptions per row). */
export function useChatterDecorWithFlags(userId: number, platform: Platform, cosmetics: boolean): { sevenTv: SevenTvCosmetics | null } {
  const key = channelKey(platform, String(userId));
  return {
    sevenTv: useResolved<SevenTvCosmetics>(sevenTv, key, cosmetics),
  };
}

/** What third-party extensions add to a chatter: 7TV paint, badge and personal emotes. */
export function useChatterDecor(userId: number, platform: Platform): { sevenTv: SevenTvCosmetics | null } {
  const cosmetics = useSettings((s) => s.sevenTvCosmetics);
  return useChatterDecorWithFlags(userId, platform, cosmetics);
}
