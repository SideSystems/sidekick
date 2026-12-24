import { useEffect } from "react";
import { getTwitchFollows } from "@/platforms/twitch/follows";
import { useTwitchSession } from "@/platforms/twitch/session";
import { clearTwitchSynced, setTwitchSynced } from "./library";

const SYNC_EVERY_MS = 10 * 60_000;

/** Keeps the library's Twitch mirror in step with the account while signed in; drops it when the user signs out. */
export function useTwitchFollowSync(): void {
  const session = useTwitchSession();
  const userId = session.phase === "signed-in" ? session.userId : null;

  useEffect(() => {
    if (!userId) return;
    const sync = () => void getTwitchFollows(userId).then(setTwitchSynced, () => undefined);
    sync();
    const timer = setInterval(sync, SYNC_EVERY_MS);
    return () => clearInterval(timer);
  }, [userId]);

  useEffect(
    () =>
      useTwitchSession.subscribe((now, before) => {
        if (before.phase === "signed-in" && now.phase === "signed-out") clearTwitchSynced();
      }),
    [],
  );
}
