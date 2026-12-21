import { create } from "zustand";
import type { PlaybackEngine } from "@/features/player/playbackEngine";

/**
 * What the clip is cut from: the last 3 minutes of the live stream, or the 3 minutes around `at` (seconds into the
 * recording, which is `duration` seconds long) of the ongoing broadcast (rewound) or of a past one (`startedAt`, ms, identifies it).
 */
export type ClipSource =
  | { kind: "live" }
  | { kind: "rewind"; at: number; duration: number }
  | { kind: "recording"; startedAt: number; at: number; duration: number };

interface ClipCreatorState {
  /** The channel being clipped; null when the editor is closed. */
  slug: string | null;
  source: ClipSource;
}

export const useClipCreator = create<ClipCreatorState>(() => ({ slug: null, source: { kind: "live" } }));

export function openClipCreator(slug: string, source: ClipSource = { kind: "live" }): void {
  useClipCreator.setState({ slug, source });
}

/** Rewound into the ongoing broadcast: clip around the frame on screen; else the live end. */
export function liveClipSource(
  engine: Pick<PlaybackEngine, "timeshifted" | "displayPosition" | "liveEdge"> | null,
  recordingStartedAt: number | null,
): ClipSource {
  if (!engine?.timeshifted || recordingStartedAt === null) return { kind: "live" };
  const duration = Math.max(0, (engine.liveEdge - recordingStartedAt) / 1000);
  return { kind: "rewind", at: Math.min(duration, Math.max(0, (engine.displayPosition - recordingStartedAt) / 1000)), duration };
}

export function closeClipCreator(): void {
  useClipCreator.setState({ slug: null });
}
