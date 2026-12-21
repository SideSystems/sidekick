import { useEffect, useRef } from "react";
import type { LiveStream } from "@/kick/types";
import { useSettings } from "@/features/settings/settings";
import { pushNotification } from "@/features/notifications/notifications";
import { channelHref, keyOf } from "@/lib/channelKey";
import { isFavorite } from "./favorites";
import type { LiveSnapshot } from "./useLiveFollows";
import { t } from "@/i18n";

/**
 * Notifies when a channel that the previous poll saw offline is now live.
 * Channels newly followed, or live at startup, have no "offline" observation
 * and therefore don't notify.
 */
export function useLiveNotifications(snapshot: LiveSnapshot): void {
  const enabled = useSettings((s) => s.liveNotifications);
  const favoritesOnly = useSettings((s) => s.liveNotificationsFor) === "favorites";
  const previous = useRef<LiveSnapshot | null>(null);

  useEffect(() => {
    if (snapshot.coveredKeys.size === 0) return;
    const before = previous.current;
    previous.current = snapshot;
    if (!before || !enabled) return;

    const wentLive: LiveStream[] = [];
    for (const [id, stream] of snapshot.streams) {
      if (!before.coveredKeys.has(id) || before.streams.has(id)) continue;
      if (favoritesOnly && !isFavorite(keyOf(stream))) continue;
      wentLive.push(stream);
    }
    if (wentLive.length === 0) return;
    for (const stream of wentLive) {
      pushNotification({
        kind: "live",
        title: t("{username} is live", { username: stream.username }),
        body: stream.title,
        href: channelHref(keyOf(stream)),
        imageUrl: stream.avatarUrl,
        thumbnailUrl: stream.thumbnailUrl,
      });
    }
  }, [snapshot, enabled, favoritesOnly]);
}
