import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, PanelRight, Play, Square, X } from "lucide-react";
import { Button } from "@/components/Button";
import { Check } from "@/components/animate-ui/icons/check";
import { Copy } from "@/components/animate-ui/icons/copy";
import { Download } from "@/components/animate-ui/icons/download";
import { Avatar } from "@/components/Avatar";
import { openChannelInMainWindow } from "@/app/openInApp";
import { startClipDownload, type ClipFormat } from "@/features/clips/ClipDownloadToast";
import { resolveChannelIdentity } from "@/features/library/library";
import type { MediaPlayer } from "@/features/player/mediaPlayer";
import { VodPlayer } from "@/features/player/VodPlayer";
import { describeError } from "@/kick/errors";
import { clipQuery } from "./channelMediaQueries";
import type { ChannelClip } from "@/kick/unofficial/channelMedia";
import { cn } from "@/lib/cn";
import { formatAgo, formatDuration, formatViewers } from "@/lib/format";
import { useChannelClips } from "./channelMediaQueries";
import { ClipEnd, clipChannelKey, clipCreatorKey, clipLink } from "./ClipModal";
import { isMedalClipId } from "@/platforms/medal/media";
import { isTwitchClipId } from "@/platforms/twitch/media";
import { t } from "@/i18n";
import { countClip } from "@/features/wrapped/activity";

const PANEL_WIDTH = 320;
const GLASS = "border border-white/[0.12] bg-[rgb(30_18_48/0.55)] backdrop-blur-xl";
const MENU_ITEM =
  "flex w-full items-center justify-between px-3 py-2 text-left text-[0.8125rem] text-paper transition-colors hover:bg-hover";

const closeWindow = () => void getCurrentWindow().close();

function useIdentity(slug: string | null) {
  return useQuery({
    queryKey: ["identity", slug],
    queryFn: () => resolveChannelIdentity(slug as string),
    enabled: slug !== null,
    staleTime: Infinity,
    retry: false,
  }).data;
}

/**
 * The clip window (`?clip=<id>`), for a clip opened from a chat window. The picture fills the window; the clip's details, its
 * actions and the window's buttons sit over its top and come and go with the player's controls, and the bar is what the
 * frameless window is dragged by. A button at the right opens the channel's other clips beside it, which play here in turn.
 */
export function ClipWindow({ id: first }: { id: string }) {
  const [id, setId] = useState(first);
  const [panel, setPanel] = useState(false);
  const [media, setMedia] = useState<MediaPlayer | null>(null);
  const clip = useQuery(clipQuery(id));
  const data = clip.data ?? null;
  const channelSlug = data ? clipChannelKey(data) : null;
  // A Medal clip has no channel here whose clips could be listed.
  const panelOpen = panel && !(data && !channelSlug);
  // Counted for SideKick Wrapped once the clip says whose it is: once per clip opened.
  useEffect(() => {
    if (channelSlug) countClip(channelSlug);
  }, [id, channelSlug]);

  useEffect(() => {
    if (data?.title)
      void getCurrentWindow()
        .setTitle(`${data.title} — SideKick`)
        .catch(() => undefined);
  }, [data?.title]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.fullscreenElement) return;
      if (panelOpen) setPanel(false);
      else closeWindow();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panelOpen]);

  const bar = <ClipBar clip={data} channelSlug={channelSlug} panel={panelOpen} onPanel={() => setPanel((open) => !open)} />;

  return (
    <div data-hole-path className="flex h-screen overflow-hidden bg-black text-paper">
      <div className="relative min-w-0 flex-1">
        {data && channelSlug && (
          <ClipEnd
            key={id}
            clip={data}
            channelSlug={channelSlug}
            media={media}
            onOpen={(target) => void openChannelInMainWindow(channelSlug, target ?? undefined).then((opened) => opened && closeWindow())}
          />
        )}
        {data ? (
          <VodPlayer
            key={id}
            src={data.sourceUrl}
            title={data.title}
            onMedia={setMedia}
            native
            ownSound
            overlay={bar}
            aboveSeek={
              data.creator && !isMedalClipId(data.id) ? <CreatorPill name={data.creator} creatorKey={clipCreatorKey(data)} /> : undefined
            }
          />
        ) : (
          <>
            {bar}
            <div className="flex size-full items-center justify-center p-8 text-center text-[0.8125rem] text-mist">
              {clip.isPending ? (
                <span className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
              ) : clip.error ? (
                describeError(clip.error)
              ) : (
                t("This clip isn't available.")
              )}
            </div>
          </>
        )}
      </div>
      <div
        aria-hidden={!panelOpen}
        inert={!panelOpen}
        className="shrink-0 overflow-hidden transition-[width] duration-[260ms] ease-out-quick motion-reduce:transition-none"
        style={{ width: panelOpen ? PANEL_WIDTH : 0 }}
      >
        {channelSlug && <MoreClips slug={channelSlug} name={data?.channel ?? channelSlug} current={id} onPick={setId} />}
      </div>
    </div>
  );
}

/** The bar over the picture: who and what, the actions, the panel switch and the window's buttons. Drags the window. */
function ClipBar({
  clip,
  channelSlug,
  panel,
  onPanel,
}: {
  clip: ChannelClip | null;
  channelSlug: string | null;
  panel: boolean;
  onPanel(): void;
}) {
  const [now] = useState(Date.now);
  const streamer = useIdentity(channelSlug);
  const name = streamer?.name ?? clip?.channel ?? channelSlug ?? clip?.creator;
  const facts = clip
    ? [
        t("{count} views", { count: formatViewers(clip.views) }),
        clip.category,
        clip.createdAt ? formatAgo(clip.createdAt, now) : null,
      ].filter(Boolean)
    : [];

  return (
    <div
      data-tauri-drag-region
      className="flex items-start gap-3.5 bg-gradient-to-b from-[rgb(8_4_14/0.85)] to-transparent pt-3.5 pr-0 pb-14 pl-5 [text-shadow:0_1px_8px_rgb(0_0_0/0.5)] select-none"
    >
      {clip && (
        <>
          <button
            type="button"
            onClick={() => channelSlug && void openChannelInMainWindow(channelSlug)}
            disabled={!channelSlug}
            aria-label={t("Open {streamerName}", { streamerName: name ?? "" })}
            title={t("Open {streamerName}", { streamerName: name ?? "" })}
            className="mt-0.5 shrink-0 rounded-full transition-[filter,scale] duration-150 hover:brightness-110 active:scale-[0.95]"
          >
            <Avatar src={streamer?.avatarUrl ?? clip.creatorAvatarUrl ?? null} name={name ?? "?"} size={38} />
          </button>
          <div data-tauri-drag-region className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p
              data-tauri-drag-region
              className="truncate font-display text-[1.0625rem] font-semibold tracking-[-0.01em]"
              title={clip.title}
            >
              {clip.title}
            </p>
            <p data-tauri-drag-region className="truncate text-[0.78rem] text-mist">
              <span className="font-semibold text-paper">{name}</span>
              {facts.map((fact) => (
                <span key={fact}>
                  <span className="text-fog"> · </span>
                  {fact}
                </span>
              ))}
            </p>
          </div>
          <ClipActions clip={clip} channelSlug={channelSlug} />
        </>
      )}
      {!clip && <span data-tauri-drag-region className="h-9 flex-1" />}
      <div className="flex h-9 items-center gap-1.5 pt-0.5">
        {!(clip && !channelSlug) && (
          <>
            <Button
              variant={panel ? "primary" : "secondary"}
              onClick={onPanel}
              disabled={!channelSlug && !panel}
              aria-pressed={panel}
              aria-label={t("More clips")}
              title={t("More clips")}
              className="w-9 px-0"
            >
              <PanelRight className="size-4" />
            </Button>
            <span aria-hidden className="mx-1 h-5 w-px bg-white/15" />
          </>
        )}
        <GlassWindowControls />
      </div>
    </div>
  );
}

/** Minimise, maximise and close as round glass buttons like the bar's others; close turns red only under the pointer. */
function GlassWindowControls() {
  const win = getCurrentWindow();
  const button =
    "flex h-9 w-10 items-center justify-center rounded-lg text-mist transition-[background-color,color,scale] duration-150 hover:text-paper active:scale-[0.94]";
  return (
    <div className="flex items-center gap-1 pr-3">
      <button
        type="button"
        aria-label={t("Minimise")}
        title={t("Minimise")}
        onClick={() => void win.minimize()}
        className={cn(button, "hover:bg-white/10")}
      >
        <Minus className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t("Maximise")}
        title={t("Maximise")}
        onClick={() => void win.toggleMaximize()}
        className={cn(button, "hover:bg-white/10")}
      >
        <Square className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={t("Close")}
        title={t("Close")}
        onClick={closeWindow}
        className={cn(button, "hover:bg-alert/90 hover:text-white")}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Who made the clip, as a small glass pill with their face. */
function CreatorPill({ name, creatorKey }: { name: string; creatorKey: string | null }) {
  const creator = useIdentity(creatorKey);
  return (
    <span
      className={cn("inline-flex w-fit items-center gap-2 rounded-full py-1 pr-3 pl-1 text-[0.75rem] text-mist [text-shadow:none]", GLASS)}
    >
      <Avatar src={creator?.avatarUrl ?? null} name={creator?.name ?? name} size={22} />
      <span>
        {t("Clipped by")} <span className="font-semibold text-paper">{creator?.name ?? name}</span>
      </span>
    </span>
  );
}

function ClipActions({ clip, channelSlug }: { clip: ChannelClip; channelSlug: string | null }) {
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
    startClipDownload({ url: clip.sourceUrl, title: clip.title }, format);
  };
  return (
    <div className="flex shrink-0 items-center gap-2 pt-0.5 [text-shadow:none]">
      {(channelSlug || isMedalClipId(clip.id)) && (
        <Button onClick={copyLink}>
          {copied ? <Check animateOnHover animateOnTap className="size-4" /> : <Copy animateOnHover animateOnTap className="size-4" />}
          {copied ? t("Copied") : t("Copy link")}
        </Button>
      )}
      {/* shortcut: the downloader takes Kick's HLS clips only; Twitch's and Medal's mp4 would need its own path. */}
      {!isTwitchClipId(clip.id) && !isMedalClipId(clip.id) && (
        <div ref={menuRef} className="relative">
          <Button aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((open) => !open)}>
            <Download animateOnHover animateOnTap className="size-4" />
            {t("Download")}
          </Button>
          {menu && (
            <div
              role="menu"
              className="absolute top-full right-0 z-20 mt-2 w-52 origin-top-right rounded-xl border border-seam-strong bg-graphite py-1.5 shadow-[var(--shadow-pop)] [text-shadow:none] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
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
    </div>
  );
}

/** The channel's most watched clips beside the player; the one playing is marked, a click plays another. */
function MoreClips({ slug, name, current, onPick }: { slug: string; name: string; current: string; onPick(id: string): void }) {
  const clips = useChannelClips(slug, "view");
  const list = clips.data?.pages.flatMap((page) => page.clips) ?? [];
  return (
    <aside className="flex h-full flex-col border-l border-seam bg-graphite" style={{ width: PANEL_WIDTH }}>
      <p className="shrink-0 px-4 pt-4 pb-2 text-2xs font-semibold tracking-[0.08em] text-fog uppercase">
        {t("More clips from {name}", { name })}
      </p>
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {clips.isPending &&
          Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex gap-3 p-2">
              <span className="h-[63px] w-28 shrink-0 animate-pulse rounded-lg bg-raised" />
              <span className="mt-1 h-3 flex-1 animate-pulse rounded bg-raised" />
            </li>
          ))}
        {list.map((c) => {
          const playing = c.id === current;
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onPick(c.id)}
                aria-current={playing || undefined}
                className={cn(
                  "group flex w-full gap-3 rounded-xl p-2 text-left transition-colors duration-150",
                  playing ? "bg-signal-soft" : "hover:bg-hover",
                )}
              >
                <span className="relative h-[63px] w-28 shrink-0 overflow-hidden rounded-lg bg-raised">
                  {c.thumbnailUrl && (
                    <img
                      src={c.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  )}
                  <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 font-mono text-[0.625rem] text-paper tabular">
                    {formatDuration(c.durationSeconds)}
                  </span>
                  {playing && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                      <Play className="size-5 fill-signal text-signal" />
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
                  <span className={cn("line-clamp-2 text-[0.8125rem] leading-snug font-semibold", playing ? "text-signal" : "text-paper")}>
                    {c.title}
                  </span>
                  <span className="text-2xs text-fog">{t("{count} views", { count: formatViewers(c.views) })}</span>
                </span>
              </button>
            </li>
          );
        })}
        {clips.hasNextPage && (
          <li className="px-2 pt-1">
            <button
              type="button"
              onClick={() => void clips.fetchNextPage()}
              disabled={clips.isFetchingNextPage}
              className="h-9 w-full rounded-lg text-xs font-semibold text-mist transition-colors hover:bg-hover hover:text-paper disabled:opacity-50"
            >
              {clips.isFetchingNextPage ? t("Loading…") : t("Show more")}
            </button>
          </li>
        )}
      </ul>
    </aside>
  );
}
