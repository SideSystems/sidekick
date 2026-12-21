import {
  CLIP_MIN_S,
  CLIP_SOURCE_MAX_S,
  CLIP_TITLE_MAX,
  finishClip,
  getLiveVod,
  startClip,
  type CreatedClip,
} from "@/kick/unofficial/clipCreate";

/** What a clip is called when `/clip` is given no title. */
export const DEFAULT_CLIP_TITLE = "Clip";

/**
 * The last `seconds` of the live stream, ready to trim from the end of the buffer Kick saves. Whole seconds, ending a
 * second before the buffer does, because Kick refuses a range that runs past it.
 */
export function lastSeconds(seconds: number, buffered: number): { start: number; duration: number } {
  const total = Math.floor(buffered);
  const duration = Math.max(CLIP_MIN_S, Math.min(Math.floor(seconds), CLIP_SOURCE_MAX_S, total));
  return { start: Math.max(0, total - duration - 1), duration };
}

/**
 * `/clip`: makes a clip of the last moments of the stream without opening the editor, the way kick.com's chat command does.
 * It is public as soon as it is made.
 */
export async function clipLastMoments(slug: string, seconds: number, title: string | null): Promise<CreatedClip> {
  const { vodId } = await getLiveVod(slug);
  const buffer = await startClip(vodId);
  return finishClip(buffer.id, (title ?? DEFAULT_CLIP_TITLE).slice(0, CLIP_TITLE_MAX), lastSeconds(seconds, buffer.durationSeconds));
}
