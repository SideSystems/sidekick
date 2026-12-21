import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useKickSession } from "@/features/auth/kickSession";
import { restoreLocalFollows, syncKickFollows } from "./library";

const SYNC_INTERVAL_MS = 5 * 60_000;
const SYNC_KEY = ["kick-follows-sync"];

/**
 * Keeps the library in step with the Kick account while the kick.com session
 * exists (on start, every 5 minutes, on window focus), and restores the local
 * list once it's gone. Renders nothing.
 */
export function KickFollowSync() {
  const status = useKickSession((s) => s.status);
  const queryClient = useQueryClient();

  useQuery({
    queryKey: SYNC_KEY,
    queryFn: async () => {
      await syncKickFollows();
      return Date.now();
    },
    enabled: status === "connected",
    // A sync is ~9 requests in a row; coming back to the window must not start another one every minute.
    staleTime: SYNC_INTERVAL_MS - 30_000,
    refetchOnWindowFocus: false,
    refetchInterval: SYNC_INTERVAL_MS,
  });

  useEffect(() => {
    if (status !== "disconnected") return;
    restoreLocalFollows();
    // Forget the last result: it is still "fresh" for a minute, so signing straight back in would
    // reuse it instead of loading the follows of the new session.
    queryClient.removeQueries({ queryKey: SYNC_KEY });
  }, [status, queryClient]);

  return null;
}
