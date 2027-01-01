import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Check } from "@/components/animate-ui/icons/check";
import { Copy } from "@/components/animate-ui/icons/copy";
import { Download } from "@/components/animate-ui/icons/download";
import { X } from "@/components/animate-ui/icons/x";
import { startClipDownload, type ClipFormat } from "@/features/clips/ClipDownloadToast";
import { StreamSoundButton } from "@/features/clips/StreamSoundButton";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { cn } from "@/lib/cn";
import { LivePill } from "@/components/LiveSignal";
import { History, RotateCcw } from "lucide-react";
import { getClip, recordingAt, type ChannelClip } from "@/kick/unofficial/channelMedia";
import { useChannelVideos, useLiveRecording } from "./channelMediaQueries";
import { PlayerTopBar } from "@/features/bigpicture/PlayerTopBar";
import { resolveChannelIdentity } from "@/features/library/library";
import { requestRewind } from "@/features/player/playbackStats";
import type { MediaPlayer } from "@/features/player/mediaPlayer";
import { overlayHoleClip } from "@/features/player/videoHole";
import { VodPlayer } from "@/features/player/VodPlayer";
import { t } from "@/i18n";
import { countClip } from "@/features/wrapped/activity";
import { channelHref, channelKey, parseChannelKey } from "@/lib/channelKey";
import { isMedalClipId, medalClipUrl } from "@/platforms/medal/media";
import { isTwitchClipId, twitchClipUrl } from "@/platforms/twitch/media";
import { useLiveNow } from "@/features/channel/useLiveNow";

const MENU_ITEM =
  "flex w-full items-center justify-between px-3 py-2 text-left text-[0.8125rem] text-paper transition-colors hover:bg-hover";

/** A Kick user name as a slug: lowercase, "_" becomes "-". */
const toSlug = (name: string) => name.toLowerCase().replace(/_/g, "-");

/** The clipped channel's key: the page's, the clip's own (Twitch), or from the channel's name (Kick). */
export function clipChannelKey(clip: ChannelClip, slug?: string): string | null {
  return slug ?? clip.channelKey ?? (clip.channel ? toSlug(clip.channel) : null);
}

/** The key of whoever clipped it, on the clip's platform; Medal's users have no channel here. */
export function clipCreatorKey(clip: ChannelClip): string | null {
  if (!clip.creator || isMedalClipId(clip.id)) return null;
  return isTwitchClipId(clip.id) ? channelKey("twitch", clip.creator) : toSlug(clip.creator);
}

/** The clip's own link on its site. */
export function clipLink(clip: ChannelClip, channelSlug: string | null): string {
  if (isMedalClipId(clip.id)) return medalClipUrl(clip.id);
  return isTwitchClipId(clip.id) ? twitchClipUrl(clip.id) : `https://kick.com/${channelSlug}/clips/${clip.id}`;
}

/** Where a clip plays from: its list's address unless there is none, or `fresh`: the viewer asked for a new one. */
export function clipSource(listed: string, lookedUp: string | undefined, fresh: boolean): string | null {
  return (fresh && lookedUp) || listed || lookedUp || null;
}

/**
 * Where the clip plays from: lists of Twitch clips leave it out (each needs its own token), so it is looked up then. `refresh`
 * looks it up (again), as Twitch's addresses run out.
 */
export function useClipSource(clip: ChannelClip): { src: string | null; refresh(): Promise<unknown> } {
  const [fresh, setFresh] = useState(false);
  const lookup = useQuery({
    queryKey: ["clip", clip.id],
    queryFn: () => getClip(clip.id),
    enabled: !clip.sourceUrl,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const refresh = async () => {
    await lookup.refetch();
    setFresh(true);
  };
  return { src: clipSource(clip.sourceUrl, lookup.data?.sourceUrl, fresh), refresh };
}

/** The face and name behind a slug, looked up once per session. */
function useIdentity(slug: string | null) {
  return useQuery({
    queryKey: ["identity", slug],
    queryFn: () => resolveChannelIdentity(slug as string),
    enabled: slug !== null,
    staleTime: Infinity,
    retry: false,
  }).data;
}

/** A choice on the clip's end screen: a picture over a label, lifting on hover. */
function EndCard({
  picture,
  label,
  sub,
  primary = false,
  delay,
  onClick,
}: {
  picture: ReactNode;
  label: string;
  sub: string;
  primary?: boolean;
  delay: number;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ animationDelay: `${delay}ms` }}
      className={cn(
        "clip-end-rise group w-56 overflow-hidden rounded-xl bg-graphite/90 text-left ring-1 transition-[translate,box-shadow] duration-200 ease-out-quick hover:-translate-y-1",
        primary ? "ring-signal-line hover:shadow-[var(--shadow-glow)]" : "ring-white/[0.08] hover:ring-white/20",
      )}
    >
      <span className="relative block aspect-video overflow-hidden bg-raised">{picture}</span>
      <span className="block px-3 py-2.5">
        <span className={cn("block text-[0.8125rem] font-semibold", primary ? "text-signal" : "text-paper")}>{label}</span>
        <span className="mt-0.5 block truncate text-2xs text-fog">{sub}</span>
      </span>
    </button>
  );
}

/** Where the end screen sends the viewer: a past recording from a second, the live stream rewound to a moment, or live (null). */
export type ClipEndTarget = { video: number; at: number | null } | { rewind: number } | null;

/**
 * The clip's end screen, over the player once it has ended: replay, the same moment in the recording (if Kick still lists it), or
 * the live stream (if on). A clip from the ongoing broadcast is watched in it rewound to the clip's moment.
 */
export function ClipEnd({
  clip,
  channelSlug,
  media,
  onOpen,
}: {
  clip: ChannelClip;
  channelSlug: string;
  media: MediaPlayer | null;
  onOpen(target: ClipEndTarget): void;
}) {
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!media) return;
    const onEnded = () => setEnded(true);
    const onPlay = () => setEnded(false);
    media.addEventListener("ended", onEnded);
    media.addEventListener("play", onPlay);
    return () => {
      media.removeEventListener("ended", onEnded);
      media.removeEventListener("play", onPlay);
    };
  }, [media]);
  const streamer = useIdentity(channelSlug);
  const streamerName = streamer?.name ?? clip.channel ?? channelSlug;
  const live = useLiveNow(channelSlug);
  // New clips come from web.kick.com without `livestreamId` (only Kick's v2 index has it, an hour or more later): their `startedAt` finds the broadcast.
  const startedAt = clip.startedAt ?? null;
  const videos = useChannelVideos(channelSlug, !!clip.livestreamId || startedAt !== null);
  const recording =
    videos.data?.find((v) => String(v.id) === clip.livestreamId) ??
    (startedAt !== null && videos.data ? recordingAt(videos.data, startedAt) : undefined);
  // Not among the past broadcasts yet: the ongoing one, if the clip was made since it started. Twitch has no rewind here.
  const kick = parseChannelKey(channelSlug).platform === "kick";
  const liveRecording = useLiveRecording(channelSlug, kick && !!live && videos.isSuccess && !recording).data;
  const ongoing =
    !recording &&
    liveRecording?.startedAt != null &&
    (startedAt ?? clip.createdAt) !== null &&
    (startedAt ?? clip.createdAt)! >= liveRecording.startedAt
      ? liveRecording.startedAt
      : null;
  // Lists say 0 for the offset; the single-clip lookup has it.
  const details = useQuery({
    queryKey: ["clip", clip.id],
    queryFn: () => getClip(clip.id),
    enabled: (!!recording || ongoing !== null) && !clip.vodOffset && startedAt === null,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const fromStart = (start: number | null) =>
    startedAt !== null && start !== null ? Math.max(0, Math.round((startedAt - start) / 1000)) : null;
  const vodOffset = clip.vodOffset ?? details.data?.vodOffset ?? fromStart(recording?.startedAt ?? ongoing) ?? null;
  const rewindTo =
    ongoing === null
      ? null
      : startedAt !== null
        ? startedAt
        : vodOffset !== null
          ? ongoing + vodOffset * 1000
          : clip.createdAt! - clip.durationSeconds * 1000;
  const past = recording
    ? { target: { video: recording.id, at: vodOffset }, title: recording.title, thumbnailUrl: recording.thumbnailUrl, at: vodOffset }
    : rewindTo !== null
      ? {
          target: { rewind: rewindTo },
          title: t("From the ongoing broadcast"),
          thumbnailUrl: clip.thumbnailUrl,
          at: Math.max(0, Math.round((rewindTo - ongoing!) / 1000)),
        }
      : null;
  if (!ended) return null;

  return (
    <div className="clip-end absolute inset-0 z-[5] flex flex-col items-center justify-center gap-6 p-6">
      <div className="clip-end-rise flex max-w-[80%] flex-col items-center gap-1 text-center" style={{ animationDelay: "120ms" }}>
        <span className="text-2xs font-semibold tracking-[0.14em] text-fog uppercase">{t("Clip finished")}</span>
        <p className="line-clamp-1 font-display text-xl font-semibold tracking-[-0.01em] text-paper">{clip.title}</p>
      </div>
      {(past || live) && (
        <div className="flex flex-wrap justify-center gap-3">
          {past && (
            <EndCard
              delay={220}
              onClick={() => onOpen(past.target)}
              label={t("Watch in the recording")}
              sub={past.title}
              picture={
                <>
                  {past.thumbnailUrl && <img src={past.thumbnailUrl} alt="" className="size-full object-cover" />}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/35 transition-colors duration-200 group-hover:bg-black/15">
                    <span className="flex size-10 items-center justify-center rounded-full bg-black/60 text-paper ring-1 ring-white/15 backdrop-blur-sm transition-transform duration-200 ease-out-quick group-hover:scale-110">
                      <History className="size-[18px]" />
                    </span>
                  </span>
                  {past.at !== null && (
                    <span className="absolute right-1.5 bottom-1.5 rounded-[4px] bg-black/75 px-1.5 py-0.5 font-mono text-2xs text-paper tabular">
                      {formatDuration(past.at)}
                    </span>
                  )}
                </>
              }
            />
          )}
          {live && (
            <EndCard
              delay={past ? 300 : 220}
              primary
              onClick={() => onOpen(null)}
              label={t("Go to the live stream")}
              sub={t("{count} watching", { count: formatViewers(live.viewers) })}
              picture={
                <span className="flex size-full items-center justify-center bg-gradient-to-br from-signal/25 via-raised to-ink">
                  <span className="relative flex size-[52px]">
                    {[0, 900].map((delay) => (
                      <span
                        key={delay}
                        aria-hidden
                        style={{ animationDelay: `${delay}ms` }}
                        className="absolute inset-0 rounded-full border-2 border-signal opacity-0 motion-safe:animate-[live-ring_1.8s_ease-out_infinite]"
                      />
                    ))}
                    <span className="relative flex size-full rounded-full ring-2 ring-signal ring-offset-2 ring-offset-raised">
                      <Avatar src={streamer?.avatarUrl ?? null} name={streamerName} size={52} />
                    </span>
                    <LivePill className="absolute -bottom-2 left-1/2 -translate-x-1/2" />
                  </span>
                </span>
              }
            />
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => media && void media.play()}
        className="clip-end-rise group flex items-center gap-2 rounded-full px-4 py-2 text-[0.8125rem] font-medium text-mist transition-colors duration-150 hover:bg-white/[0.06] hover:text-paper"
        style={{ animationDelay: past && live ? "380ms" : "300ms" }}
      >
        <RotateCcw className="size-4 transition-transform duration-300 ease-out-quick group-hover:-rotate-[120deg]" />
        {t("Replay")}
      </button>
    </div>
  );
}

/**
 * Clip in an overlay over the page; Esc or a click outside closes it. The live stream is muted meanwhile unless the viewer keeps its sound. Under the picture: the streamer
 * (face, name, a way to their channel), the title, and who clipped it with their face.
 */
export function ClipModal({
  clip,
  name = clip.channel ?? null,
  slug,
  onClose,
}: {
  clip: ChannelClip;
  name?: string | null;
  /** The clipped channel, when the page knows it; otherwise it is taken from the name. */
  slug?: string;
  onClose(): void;
}) {
  const [now] = useState(Date.now);
  const channelSlug = slug ?? clip.channelKey ?? (name ? toSlug(name) : null);
  const streamer = useIdentity(channelSlug);
  const creator = useIdentity(clipCreatorKey(clip));
  const { src: source, refresh } = useClipSource(clip);
  const medal = isMedalClipId(clip.id);
  // A Medal clip is its poster's own: they stand where the streamer does.
  const streamerName = streamer?.name ?? name ?? channelSlug ?? (medal ? clip.creator : null) ?? "Clip";
  const streamerAvatar = streamer?.avatarUrl ?? clip.creatorAvatarUrl ?? null;

  // Counted for SideKick Wrapped, once per clip opened.
  useEffect(() => {
    if (channelSlug) countClip(channelSlug);
  }, [clip.id, channelSlug]);

  const [media, setMedia] = useState<MediaPlayer | null>(null);
  const [, navigate] = useLocation();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const [copied, setCopied] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [menu]);
  const copyLink = () => {
    void navigator.clipboard.writeText(clipLink(clip, channelSlug)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  const save = (format: ClipFormat) => {
    setMenu(false);
    if (source) startClipDownload({ url: source, title: clip.title }, format);
  };

  const facts = [
    t("{count} views", { count: formatViewers(clip.views) }),
    clip.category,
    clip.createdAt ? formatAgo(clip.createdAt, now) : null,
  ].filter(Boolean);
  const streamerFace = <Avatar src={streamerAvatar} name={streamerName} size={48} />;

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={clip.title}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      // mpv draws the clip under the page: nothing on the way to it may paint or move (videoHole.ts).
      data-hole-path
      data-hole-still
      className="fixed inset-0 z-50 flex items-center justify-center p-8 motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]"
    >
      <div ref={overlayHoleClip} aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-black/75" />
      <div
        data-hole-path
        data-hole-still
        className="flex w-[min(1100px,100%,calc((100vh-190px)*16/9))] flex-col gap-4 motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)] [[data-bp]_&]:w-[min(1600px,100%,calc((100vh-190px)*16/9))]"
      >
        <div data-hole-path className="relative aspect-video overflow-hidden rounded-2xl ring-1 ring-white/[0.08]">
          <Button
            variant="ghost"
            className="absolute top-3 right-3 z-10 w-9 px-0 bg-black/50 backdrop-blur-sm"
            aria-label={t("Close clip")}
            title={t("Close (Esc)")}
            onClick={onClose}
          >
            <X animateOnHover animateOnTap className="size-4" />
          </Button>
          {channelSlug && (
            <ClipEnd
              clip={clip}
              channelSlug={channelSlug}
              media={media}
              onOpen={(target) => {
                onClose();
                if (target && "rewind" in target) requestRewind(channelSlug, target.rewind);
                navigate(
                  `${channelHref(channelSlug)}${target && "video" in target ? `/videos/${target.video}${target.at ? `?t=${target.at}` : ""}` : ""}`,
                );
              }}
            />
          )}
          {source && (
            <VodPlayer
              src={source}
              title={clip.title}
              onMedia={setMedia}
              native
              level={2}
              onRetry={refresh}
              ownSound
              top={
                <PlayerTopBar
                  slug={channelSlug ?? undefined}
                  name={streamerName}
                  avatarUrl={streamerAvatar}
                  title={clip.title}
                  onOpen={onClose}
                />
              }
            />
          )}
        </div>
        <div className="flex items-center gap-4 px-1">
          {channelSlug ? (
            <Link
              href={channelHref(channelSlug)}
              onClick={onClose}
              aria-label={t("Open {streamerName}", { streamerName: streamerName })}
              className="shrink-0 rounded-full"
            >
              {streamerFace}
            </Link>
          ) : (
            streamerFace
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg leading-snug font-semibold tracking-[-0.01em] text-paper" title={clip.title}>
              {clip.title}
            </p>
            <p className="mt-0.5 truncate text-[0.8125rem] text-mist">
              <span className="font-semibold text-paper/90">{streamerName}</span>
              {facts.map((fact) => (
                <span key={fact}>
                  <span className="text-fog"> · </span>
                  {fact}
                </span>
              ))}
            </p>
          </div>
          <StreamSoundButton setting="clipWatchStreamSound" />
          {(channelSlug || medal) && (
            <Button variant="secondary" onClick={copyLink}>
              {copied ? <Check animateOnHover animateOnTap className="size-4" /> : <Copy animateOnHover animateOnTap className="size-4" />}
              {copied ? t("Copied") : t("Copy link")}
            </Button>
          )}
          {/* shortcut: the downloader takes Kick's HLS clips only; Twitch's and Medal's mp4 would need its own path. */}
          {!isTwitchClipId(clip.id) && !medal && (
            <div ref={menuRef} className="relative shrink-0">
              <Button variant="secondary" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)}>
                <Download animateOnHover animateOnTap className="size-4" />
                {t("Download")}
              </Button>
              {menu && (
                <div
                  role="menu"
                  className="absolute right-0 bottom-full z-10 mb-2 w-52 origin-bottom-right rounded-xl border border-seam-strong bg-graphite py-1.5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
                >
                  <p className="px-3 pt-1 pb-1 text-2xs font-semibold tracking-wide text-fog uppercase">{t("Video file")}</p>
                  <button role="menuitem" type="button" onClick={() => save("ts")} className={MENU_ITEM}>
                    {t("TS")} <span className="text-fog">{t("original")}</span>
                  </button>
                  <button role="menuitem" type="button" onClick={() => save("mp4")} className={MENU_ITEM}>
                    {t("MP4")}
                  </button>
                  <div className="my-1.5 border-t border-seam" />
                  <button role="menuitem" type="button" onClick={() => save("m4a")} className={MENU_ITEM}>
                    {t("Audio only")} <span className="text-fog">M4A</span>
                  </button>
                </div>
              )}
            </div>
          )}
          {clip.creator && !medal && (
            <div
              className="flex shrink-0 items-center gap-2.5 rounded-full bg-raised py-1.5 pr-4 pl-1.5 ring-1 ring-white/[0.06]"
              title={t("Clipped by")}
            >
              <Avatar src={creator?.avatarUrl ?? null} name={creator?.name ?? clip.creator} size={32} />
              <span className="flex flex-col leading-tight">
                <span className="text-2xs text-fog">{t("Clipped by")}</span>
                <span className="text-[0.8125rem] font-semibold text-paper">{creator?.name ?? clip.creator}</span>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
