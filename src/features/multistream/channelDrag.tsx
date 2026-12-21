import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "wouter";
import { closeMiniPlayer } from "@/features/player/miniPlayer";
import { playsNatively, requestHandoff } from "@/features/player/playerHandoff";
import { startMulti } from "./multiStore";
import { create } from "zustand";
import { Plus } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

import { shouldUseViewTransition, tileTransitionName, withViewTransition } from "./viewTransition";
export { shouldUseViewTransition, tileTransitionName, withViewTransition };

/** A channel picked up from the sidebar or the search. */
export interface DraggedChannel {
  key: string;
  name: string;
  avatarUrl: string | null;
}

interface ChannelDragState {
  channel: DraggedChannel | null;
  /** The pointer has left the sidebar: the channel is on its way somewhere else. */
  outside: boolean;
  /** The drop target under the pointer (its `data-channel-drop`), if any. */
  over: string | null;
}

/** The sidebar's drag of a channel, for the places it can be dropped on to show themselves. */
export const useChannelDrag = create<ChannelDragState>(() => ({ channel: null, outside: false, over: null }));

export const DROP_ATTR = "data-channel-drop";

/** The drop target under a point: the nearest element marked `data-channel-drop` around anything there. */
export function dropTargetAt(x: number, y: number): string | null {
  for (const element of document.elementsFromPoint(x, y)) {
    const target = element.closest(`[${DROP_ATTR}]`);
    if (target) return target.getAttribute(DROP_ATTR);
  }
  return null;
}

const handlers = new Map<string, (channel: DraggedChannel) => void>();

/** Makes `id` a drop target for sidebar channels while the calling component is mounted. */
export function useChannelDrop(id: string, onDrop: (channel: DraggedChannel) => void): void {
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    const handler = (channel: DraggedChannel) => latest.current(channel);
    handlers.set(id, handler);
    return () => {
      if (handlers.get(id) === handler) handlers.delete(id);
    };
  }, [id]);
}

/**
 * A channel page's player as a drop target: a channel dropped on it makes a multistream of the two. The stream playing goes on in its
 * tile (see playerHandoff) and glides there (the player and the tile share a view-transition name). The native player can't glide:
 * it plays on unseen until the tile plays.
 */
export function usePlayerDropToMulti(playing: string): void {
  const [, navigate] = useLocation();
  useChannelDrop("player", (dropped) => {
    const key = playing.toLowerCase();
    if (dropped.key === key) return;
    requestHandoff(key);
    // All inside the transition: the old page is pictured with the stream still in it, then the player is taken down (it parks its
    // video for the tile instead of stopping) and the multistream opens, at once and in that order.
    withViewTransition(
      () => {
        flushSync(closeMiniPlayer);
        startMulti([key, dropped.key]);
        flushSync(() => navigate("/multi"));
      },
      undefined,
      !playsNatively(key),
    );
  });
}

/** Hands a dropped channel to its target; false when nothing there takes it. */
export function dropChannel(target: string, channel: DraggedChannel): boolean {
  const handler = handlers.get(target);
  handler?.(channel);
  return handler !== undefined;
}

/**
 * Over a player or the multistream grid while a sidebar channel is dragged: a quiet dashed edge once the channel leaves the sidebar,
 * and over it the two channels side by side, the dropped one sliding in, so it is plain a drop makes a multistream of them.
 * `current` is what already plays there (null on the multistream page, which only adds).
 */
export function MultiDropOverlay({
  id,
  current,
  full = false,
}: {
  id: string;
  current: DraggedChannel | null;
  /** The multistream has no room left: the drop would do nothing. */
  full?: boolean;
}) {
  const channel = useChannelDrag((s) => s.channel);
  const outside = useChannelDrag((s) => s.outside);
  const over = useChannelDrag((s) => s.over === id);
  const same = channel !== null && current !== null && channel.key === current.key;
  if (!channel || !outside || same) return null;
  const blocked = full;

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] transition-[background-color,backdrop-filter] duration-200 ease-out-quick motion-safe:animate-[fade-in_150ms_ease-out]",
        over ? "bg-black/60 backdrop-blur-[3px]" : "bg-black/15",
      )}
    >
      {/* The edge: dashed and faint while the channel is on its way, solid and glowing once it is over this place. */}
      <span
        className={cn(
          "absolute inset-2 rounded-xl border-2 transition-[border-color,box-shadow,inset] duration-200 ease-out-quick",
          over
            ? blocked
              ? "inset-1 border-solid border-alert/70"
              : "inset-1 border-solid border-signal shadow-[0_0_0_4px_rgb(83_252_24/0.12),inset_0_0_60px_rgb(83_252_24/0.12)]"
            : "border-dashed border-signal/40",
        )}
      />
      {over ? (
        <div className="flex flex-col items-center gap-4 motion-safe:animate-[pop-in_220ms_ease-out]">
          <div className="flex items-center gap-3">
            {current && (
              <>
                <DropCard channel={current} />
                <span className="grid size-8 place-items-center rounded-full bg-signal text-signal-ink shadow-[0_0_24px_rgb(83_252_24/0.45)]">
                  <Plus className="size-4" strokeWidth={3} />
                </span>
              </>
            )}
            <DropCard channel={channel} arriving />
          </div>
          <span
            className={cn(
              "rounded-full px-3.5 py-1 text-xs font-semibold shadow-[var(--shadow-pop)]",
              blocked ? "bg-alert/90 text-paper" : "bg-signal text-signal-ink",
            )}
          >
            {blocked
              ? t("The multistream is full")
              : current
                ? t("Drop to watch both in a multistream")
                : t("Drop to add to the multistream")}
          </span>
        </div>
      ) : (
        <span className="rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-mist ring-1 ring-signal/30 backdrop-blur-sm">
          {current ? t("Drop here for a multistream") : t("Drop here to add the stream")}
        </span>
      )}
    </div>
  );
}

/** A channel carried out of the sidebar or the search, following the pointer. */
export function ChannelBubble({ channel }: { channel: DraggedChannel }) {
  return (
    <div className="inline-flex max-w-56 items-center gap-2 rounded-full bg-graphite/95 py-1 pr-3.5 pl-1 shadow-[var(--shadow-pop)] ring-2 ring-signal backdrop-blur-sm motion-safe:animate-[pop-in_160ms_ease-out]">
      <Avatar src={channel.avatarUrl} name={channel.name} size={32} />
      <span className="truncate text-xs font-semibold text-paper">{channel.name}</span>
    </div>
  );
}

function DropCard({ channel, arriving = false }: { channel: DraggedChannel; arriving?: boolean }) {
  return (
    <div
      className={cn(
        "flex w-36 flex-col items-center gap-2 rounded-2xl bg-graphite/90 px-3 py-3.5 ring-1 ring-white/10 shadow-[var(--shadow-pop)]",
        arriving && "ring-signal/60 motion-safe:animate-[drop-arrive_320ms_cubic-bezier(0.22,1,0.36,1)]",
      )}
    >
      <Avatar src={channel.avatarUrl} name={channel.name} size={48} />
      <span className="max-w-full truncate text-xs font-semibold text-paper">{channel.name}</span>
    </div>
  );
}
