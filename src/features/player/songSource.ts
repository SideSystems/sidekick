import type { SongSource } from "@/features/integrations/listen";
import { MpvEngine } from "./mpvEngine";
import { MpvMedia } from "./mpvMedia";

/** What song recognition listens to: mpv when `player` is one, else the `<video>`; null when nothing plays. */
export function songSource(player: object | null, video: HTMLVideoElement | null): SongSource | null {
  return player instanceof MpvEngine || player instanceof MpvMedia ? player : video;
}
