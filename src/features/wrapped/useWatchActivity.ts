import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseChannelKey } from "@/lib/channelKey";
import { channelQuery } from "@/features/channel/useChannel";
import { useTwitchChannel } from "@/platforms/twitch/channel";
import { useWindowHidden } from "@/features/window/windowState";
import { saveLeftLive } from "@/features/player/resumePosition";
import { countMultistream, countWatch } from "./activity";

/** How often time watched is added while a stream plays. */
const WATCH_TICK_MS = 15_000;
/** A shorter look at a stream doesn't move the spot its recording continues from. */
const MIN_VISIT_MS = 60_000;

/**
 * Counts the time a live stream plays in a player, with the category it is in. Each player counts for itself, so two streams
 * playing at once in the multistream count twice. It also remembers how far the stream was watched, where its recording then
 * continues: `position` is the wall clock (ms) of the frame on screen, null while unknown.
 */
export function useWatchActivity(channelKey: string, playing: boolean, position?: () => number | null): void {
  const { platform, slug } = parseChannelKey(channelKey);
  const kick = useQuery({ ...channelQuery(channelKey), enabled: platform === "kick" });
  const twitch = useTwitchChannel(platform === "twitch" ? slug : "");
  const category = (platform === "kick" ? kick.data?.category?.name : twitch.data?.stream?.category?.name) ?? null;
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const positionRef = useRef(position);
  positionRef.current = position;

  useEffect(() => {
    if (!playing) return;
    const began = Date.now();
    let last = began;
    const count = () => {
      const now = Date.now();
      countWatch(channelKey, categoryRef.current, now - last);
      last = now;
    };
    const remember = (at: number | null) => at !== null && Date.now() - began >= MIN_VISIT_MS && saveLeftLive(channelKey, at);
    const tick = setInterval(() => {
      count();
      remember(positionRef.current?.() ?? Date.now());
    }, WATCH_TICK_MS);
    return () => {
      clearInterval(tick);
      count();
      // The player may be gone by now and not know its position: the last tick's then stays.
      remember(positionRef.current ? positionRef.current() : Date.now());
    };
  }, [channelKey, playing]);
}

/** Counts the time the multistream is open (and the window not hidden in the tray), by how many streams it holds. */
export function useMultistreamActivity(streams: number): void {
  const hidden = useWindowHidden((s) => s.hidden);
  useEffect(() => {
    if (hidden || streams === 0) return;
    let last = Date.now();
    const count = () => {
      const now = Date.now();
      countMultistream(streams, now - last);
      last = now;
    };
    const tick = setInterval(count, WATCH_TICK_MS);
    return () => {
      clearInterval(tick);
      count();
    };
  }, [streams, hidden]);
}
