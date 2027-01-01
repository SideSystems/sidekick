import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { channelHref } from "@/lib/channelKey";
import { usePlaybackSource } from "./playbackSource";
import { useChannelIdentity } from "@/features/channel/useChannelIdentity";
import { createPortal } from "react-dom";
import { Maximize2, VolumeX } from "lucide-react";
import { Pause } from "@/components/animate-ui/icons/pause";
import { Play } from "@/components/animate-ui/icons/play";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { X } from "@/components/animate-ui/icons/x";
import { useLocation } from "wouter";
import { cn } from "@/lib/cn";
import { setChannelSound, updateSettings, useChannelSound, useSettings, type Settings } from "@/features/settings/settings";
import { closeMiniPlayer, frontPlayerNode, mountPlayerNode, playerNodeFor, prunePlayerNodes, usePlayerDock } from "./miniPlayer";
import { syncVideoHole } from "./videoHole";
import { SONG_BAR_HEIGHT, useSongPlayer } from "@/features/chat/songPlayer";
import { useSidePanelWidth } from "@/app/side/SidePanel";
import { MINI_ATTR } from "@/app/side/sideMotion";
import { useSideTheme } from "@/app/side/sideTheme";
import { t } from "@/i18n";

const NativePlayer = lazy(() => import("./NativePlayer").then((m) => ({ default: m.NativePlayer })));

/** The app's live player in front, in the channel page's slot or floating as the mini player, and the ones panels keep playing behind it. */
export function PlayerHost() {
  const slug = usePlayerDock((s) => s.slug);
  const docked = usePlayerDock((s) => s.slot !== null);
  const kept = usePlayerDock((s) => s.kept);
  const embedPlayer = useSettings((s) => s.embedPlayer);

  // Kick's embed replaces our player everywhere, the mini player included.
  useEffect(() => {
    if (embedPlayer && !docked) closeMiniPlayer();
  }, [embedPlayer, docked]);

  // One flat list, keyed by channel: a player moving between the front and the kept ones is never mounted again.
  const players = slug ? [slug, ...kept.filter((k) => k !== slug)] : kept;
  const playersKey = players.join("\n");
  useEffect(() => prunePlayerNodes(), [playersKey]);

  return (
    <>
      {players.map((s) =>
        createPortal(
          <Suspense fallback={null}>
            <NativePlayer key={s} slug={s} mini={s !== slug || !docked} background={s !== slug} />
          </Suspense>,
          playerNodeFor(s),
          s,
        ),
      )}
      {slug && !docked && <MiniPlayer key={slug} slug={slug} />}
    </>
  );
}

type Corner = Settings["miniPlayerLayout"]["corner"];

/** Keeps clear of the top bar and the rail. */
const INSET = { top: 64, right: 16, bottom: 16, left: 72 };
/** Left inset while the sidebar shows names. */
const RAIL_EXPANDED_INSET = 248;
const MIN_WIDTH = 240;
const MAX_WIDTH = 960;
/** Pointer travel before a press on the player counts as a drag. */
const DRAG_SLOP = 4;

function clampWidth(width: number, viewportWidth: number): number {
  return Math.round(Math.min(MAX_WIDTH, viewportWidth * 0.6, Math.max(MIN_WIDTH, width)));
}

function cornerPosition(corner: Corner, width: number, height: number, vw: number, vh: number, left: number, bar: number) {
  return {
    x: corner.endsWith("left") ? left : vw - INSET.right - width,
    y: corner.startsWith("top") ? INSET.top : vh - bar - INSET.bottom - height,
  };
}

function nearestCorner(centerX: number, centerY: number, vw: number, vh: number): Corner {
  return `${centerY < vh / 2 ? "top" : "bottom"}-${centerX < vw / 2 ? "left" : "right"}`;
}

function useViewport() {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

type Gesture =
  | { kind: "press"; startX: number; startY: number; originX: number; originY: number }
  | { kind: "drag"; startX: number; startY: number; originX: number; originY: number }
  | { kind: "resize"; startX: number; startY: number; startWidth: number };

/**
 * Floating player shown while browsing away from the stream. Drag it anywhere;
 * it snaps to the nearest corner. Resize from the inner corner, double-click
 * or ⤢ to return to the channel, × to stop.
 */
function MiniPlayer({ slug }: { slug: string }) {
  const [, navigate] = useLocation();
  const identity = useChannelIdentity(slug);
  const live = usePlaybackSource(slug).data?.live;
  const layout = useSettings((s) => s.miniPlayerLayout);
  const { muted } = useChannelSound(slug);
  const viewport = useViewport();
  const gesture = useRef<Gesture | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);

  const width = clampWidth(dragWidth ?? layout.width, viewport.w);
  const height = Math.round((width * 9) / 16);
  const railExpanded = useSettings((s) => s.sidebarExpanded);
  // The SIDEKICK theme has its own list of channels on the left (src/app/side).
  const side = useSideTheme();
  const panel = useSidePanelWidth();
  const left = side ? INSET.right + (panel > 0 ? panel + 12 : 0) : railExpanded ? RAIL_EXPANDED_INSET : INSET.left;
  const bar = useSongPlayer((s) => (s.song ? SONG_BAR_HEIGHT : 0));
  const rest = cornerPosition(layout.corner, width, height, viewport.w, viewport.h, left, bar);
  const pos = dragPos ?? rest;
  const name = identity?.name ?? slug;

  // Moved by a transform, which no ResizeObserver sees: the native player's picture (videoHole.ts) follows from here.
  useLayoutEffect(() => syncVideoHole(), [pos.x, pos.y, width, height]);

  // The stream ended while minimised: nothing left to watch.
  useEffect(() => {
    if (live === false) closeMiniPlayer();
  }, [live]);

  useEffect(() => {
    const video = frontPlayerNode()?.querySelector("video");
    if (!video) return;
    const sync = () => setPaused(video.paused);
    sync();
    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    return () => {
      video.removeEventListener("play", sync);
      video.removeEventListener("pause", sync);
    };
  }, []);

  const expand = () => navigate(channelHref(slug));

  const togglePlay = () => {
    const video = frontPlayerNode()?.querySelector("video");
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button, [data-resize]")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind: "press", startX: event.clientX, startY: event.clientY, originX: pos.x, originY: pos.y };
  };

  const onResizeDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind: "resize", startX: event.clientX, startY: event.clientY, startWidth: width };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.kind === "resize") {
      // The handle sits on the inner corner, so growing means moving away from the anchored one.
      const growX = layout.corner.endsWith("right") ? -dx : dx;
      const growY = (layout.corner.startsWith("bottom") ? -dy : dy) * (16 / 9);
      setDragWidth(clampWidth(g.startWidth + Math.max(growX, growY), viewport.w));
      return;
    }
    if (g.kind === "press" && Math.hypot(dx, dy) < DRAG_SLOP) return;
    gesture.current = { ...g, kind: "drag" };
    setDragPos({
      x: Math.min(viewport.w - width, Math.max(0, g.originX + dx)),
      y: Math.min(viewport.h - height, Math.max(0, g.originY + dy)),
    });
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === "drag" && dragPos) {
      const corner = nearestCorner(dragPos.x + width / 2, dragPos.y + height / 2, viewport.w, viewport.h);
      updateSettings({ miniPlayerLayout: { ...layout, corner } });
    } else if (g?.kind === "resize" && dragWidth !== null) {
      updateSettings({ miniPlayerLayout: { ...layout, width: dragWidth } });
    }
    setDragPos(null);
    setDragWidth(null);
  };

  const moving = dragPos !== null || dragWidth !== null;
  const handleAt = {
    // Opposite the anchored corner.
    vertical: layout.corner.startsWith("bottom") ? "top-0" : "bottom-0",
    horizontal: layout.corner.endsWith("right") ? "left-0" : "right-0",
    cursor: layout.corner === "bottom-right" || layout.corner === "top-left" ? "cursor-nwse-resize" : "cursor-nesw-resize",
  };

  return (
    <div
      role="region"
      {...{ [MINI_ATTR]: slug }}
      aria-label={t("Mini player: {name}", { name: name })}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(e) => !(e.target as HTMLElement).closest("button") && expand()}
      // The glide to a corner runs without telling anyone where the player is: off while mpv draws under the page (index.css).
      data-hole-still
      className={cn("fixed top-0 left-0 z-40 touch-none select-none", dragPos ? "cursor-grabbing" : "cursor-grab")}
      style={{
        width,
        height,
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        transition: moving ? "none" : "transform 240ms var(--ease-out-quick)",
      }}
    >
      <div
        // On the way to the video: see-through (and no pop-in) while mpv draws under the page (index.css).
        data-hole-path
        data-hole-still
        className={cn(
          "group relative size-full overflow-hidden rounded-xl bg-black ring-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_180ms_var(--ease-out-quick)]",
          moving ? "ring-signal-line" : "ring-white/[0.08]",
        )}
      >
        <div
          ref={(el) => {
            // A route change re-renders this and re-runs the ref; by then the channel page may already have taken the node back.
            if (el && usePlayerDock.getState().slot === null) mountPlayerNode(el);
          }}
          className="pointer-events-none absolute inset-0"
        />

        {/* Controls fade in on hover (and stay while paused). */}
        <div
          className={cn(
            "absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/70 via-transparent to-black/60 transition-opacity duration-150",
            paused || moving ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
          )}
        >
          <div className="flex items-center gap-1 p-1.5 pl-3">
            <span
              data-decor-anim
              className="size-1.5 shrink-0 rounded-full bg-signal motion-safe:animate-[signal-pulse_2s_ease-in-out_infinite]"
            />
            <span className="ml-1 min-w-0 flex-1 truncate text-xs font-semibold text-paper">{name}</span>
            <MiniButton label={t("Back to the stream")} onClick={expand}>
              <Maximize2 />
            </MiniButton>
            <MiniButton label={t("Close")} onClick={closeMiniPlayer}>
              <X animateOnHover animateOnTap size={24} />
            </MiniButton>
          </div>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={paused ? t("Play") : t("Pause")}
              className="flex size-11 items-center justify-center rounded-full bg-black/55 text-paper backdrop-blur-sm transition-[background-color,transform,translate,scale] duration-150 hover:bg-black/75 active:scale-95 [&>svg]:size-5"
            >
              {paused ? (
                <Play animateOnHover animateOnTap size={24} className="translate-x-px fill-current" />
              ) : (
                <Pause animateOnHover animateOnTap size={24} className="fill-current" />
              )}
            </button>
          </div>
          <div className="flex items-center gap-1 p-1.5">
            <MiniButton label={muted ? t("Unmute") : t("Mute")} onClick={() => setChannelSound(slug, { muted: !muted })}>
              {muted ? <VolumeX /> : <Volume2 animateOnHover animateOnTap size={24} />}
            </MiniButton>
            <span className="ml-auto mr-1.5 rounded-[4px] bg-signal px-1.5 py-px text-[0.625rem] font-bold tracking-[0.06em] text-signal-ink">
              {t("LIVE")}
            </span>
          </div>
        </div>

        <div
          data-resize
          role="separator"
          aria-label={t("Resize mini player")}
          onPointerDown={onResizeDown}
          className={cn("absolute size-5", handleAt.vertical, handleAt.horizontal, handleAt.cursor)}
        />
      </div>
    </div>
  );
}

function MiniButton({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-7 items-center justify-center rounded-md text-paper/90 transition-colors duration-100 hover:bg-white/15 hover:text-paper [&>svg]:size-4"
    >
      {children}
    </button>
  );
}
