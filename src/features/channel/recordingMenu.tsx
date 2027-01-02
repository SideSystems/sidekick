import { useCallback, useState, type MouseEvent } from "react";
import { FileVideo, Link } from "lucide-react";
import { pageUrlFor } from "@/app/crumbs";
import { ContextMenu, type ContextMenuItem } from "@/components/ContextMenu";
import { copyLink } from "@/components/CopiedBubble";
import { bestVariantUrl } from "@/features/player/dvrPlaylist";
import { isTwitchVod } from "@/features/player/vodSource";
import { t } from "@/i18n";
import { getRecordingSource, type ChannelVideo } from "@/kick/unofficial/channelMedia";
import { channelHref, isKickKey } from "@/lib/channelKey";
import { call } from "@/lib/ipc";
import { twitchVideoSource } from "@/platforms/twitch/media";

/** The m3u8 of a recording's best quality, for another player or a downloader. */
async function bestPlaylistUrl(slug: string, video: ChannelVideo): Promise<string> {
  let master: string | null;
  if (isKickKey(slug)) master = video.sourceUrl ?? (video.recordingId && (await getRecordingSource(video.recordingId)));
  else {
    const answer = await twitchVideoSource(video.id);
    master = "src" in answer ? answer.src : null;
  }
  if (!master) throw new Error("recording has no source");
  return bestVariantUrl(await loadText(master), master) ?? master;
}

async function loadText(url: string): Promise<string> {
  // Twitch's playlists have CORS headers for twitch.tv only.
  if (isTwitchVod(url)) return new TextDecoder().decode(await call<ArrayBuffer>("twitch_vod_fetch", { url }));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`playlist answered ${response.status}`);
  return response.text();
}

/** The right-click menu of a recording: its page and its m3u8. `locked` leaves out the m3u8 the viewer cannot get. */
export function useRecordingMenu(slug: string, video: ChannelVideo | undefined, locked = false) {
  const [open, setOpen] = useState<{ x: number; y: number; of: Element } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const onContextMenu = (event: MouseEvent) => {
    if (!video) return;
    event.preventDefault();
    setOpen({ x: event.clientX, y: event.clientY, of: event.currentTarget });
  };
  if (!open || !video) return { onContextMenu, menu: null };
  const url = pageUrlFor(`${channelHref(slug)}/videos/${video.id}`, video.recordingId);
  const items: ContextMenuItem[] = [
    ...(url ? [{ label: t("Copy link"), icon: Link, onSelect: () => copyLink(url, open.of, "bottom") }] : []),
    // Twitch gives the app no sub-only recording, whoever asks.
    ...(locked || (video.subOnly && !isKickKey(slug))
      ? []
      : [{ label: t("Copy m3u8 address"), icon: FileVideo, onSelect: () => copyLink(bestPlaylistUrl(slug, video), open.of, "bottom") }]),
  ];
  return { onContextMenu, menu: <ContextMenu at={open} title={video.title} items={items} onClose={close} /> };
}
