import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { useKickSession } from "@/features/auth/kickSession";
import { CENTRIFUGO_REACHABLE } from "@/kick/unofficial/centrifugo";
import { connectUserRealtime, userRealtimeAction } from "@/kick/unofficial/userRealtime";

/** Kick's list of live streams can lag the go-live push by a moment, so the refetch is repeated once. */
const SECOND_LOOK_MS = 5_000;

/** True while the go-live push is flowing, so the live-follows poll can slow down. */
export const useUserRealtimeConnected = create<boolean>(() => false);

/**
 * While signed in to kick.com: a push that someone followed went live, or that the channel points moved, refetches those queries at
 * once instead of at the next poll. Signed out nothing is opened. The polls stay either way.
 */
export function useUserRealtime(): void {
  const queryClient = useQueryClient();
  const signedIn = useKickSession((s) => s.status === "connected");
  useEffect(() => {
    // Off while Centrifugo refuses the webview's origin (see CENTRIFUGO_REACHABLE): the socket would only fail and retry.
    if (!signedIn || !CENTRIFUGO_REACHABLE) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const refetch = (queryKey: string[]) => void queryClient.invalidateQueries({ queryKey });
    const source = connectUserRealtime({
      onStatus: (connected) => useUserRealtimeConnected.setState(connected, true),
      onEvent: (_channel, event) => {
        const action = userRealtimeAction(event);
        if (!action) return;
        refetch([action]);
        if (action === "live-follows") {
          const timer = setTimeout(() => {
            timers.delete(timer);
            refetch([action]);
          }, SECOND_LOOK_MS);
          timers.add(timer);
        }
      },
    });
    return () => {
      source.dispose();
      for (const timer of timers) clearTimeout(timer);
    };
  }, [signedIn, queryClient]);
}
