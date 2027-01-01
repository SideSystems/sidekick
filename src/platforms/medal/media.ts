/**
 * Medal.tv clips (UNDOCUMENTED, anonymous: medal.tv/api/content/{id}), in the shape the Kick clips use, so the same cards, clip overlay
 * and clip window show them. A Medal clip's id is `medal:<id>`. It has no Kick or Twitch channel, only who posted it (`creator`).
 */
import { z } from "zod";
import type { ChannelClip } from "@/kick/unofficial/channelMedia";
import { call } from "@/lib/ipc";

const CLIP_PREFIX = "medal:";
const CLIP_ID = /^[A-Za-z0-9_-]{5,40}$/;

export function isMedalClipId(id: string): boolean {
  return id.startsWith(CLIP_PREFIX) && CLIP_ID.test(id.slice(CLIP_PREFIX.length));
}

/** `medal.tv/games/<game>/clips/<id>` or `medal.tv/clips/<id>`, with or without a language first → the app's clip id; null for any other link. */
export function medalClipIdFromUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname.replace(/^(www|m)\./, "") !== "medal.tv") return null;
  const id = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?(?:\/games\/[^/]+)?\/clips?\/([^/]+)/i.exec(url.pathname)?.[1];
  return id && CLIP_ID.test(id) ? CLIP_PREFIX + id : null;
}

/** Medal's own link to a clip, for "Copy link"; it leads to the clip's page under its game. */
export function medalClipUrl(id: string): string {
  return `https://medal.tv/clips/${id.slice(CLIP_PREFIX.length)}`;
}

const Found = z.object({
  video: z.string(),
  content: z.object({
    contentId: z.string(),
    contentTitle: z.string().nullish(),
    thumbnail360p: z.string().nullish(),
    videoLengthSeconds: z.number().nullish(),
    views: z.number().nullish(),
    created: z.number().nullish(),
    poster: z.object({ displayName: z.string().nullish(), thumbnail: z.string().nullish() }).nullish(),
    category: z.object({ categoryName: z.string().nullish() }).nullish(),
  }),
});

export function parseMedalClip(raw: unknown): ChannelClip | null {
  const parsed = Found.safeParse(raw);
  if (!parsed.success) return null;
  const { video, content } = parsed.data;
  return {
    id: CLIP_PREFIX + content.contentId,
    title: content.contentTitle || "Medal",
    thumbnailUrl: content.thumbnail360p || null,
    durationSeconds: content.videoLengthSeconds ?? 0,
    views: content.views ?? 0,
    createdAt: content.created ?? null,
    creator: content.poster?.displayName || null,
    creatorAvatarUrl: content.poster?.thumbnail || null,
    category: content.category?.categoryName || null,
    sourceUrl: video,
  };
}

/** One clip by the app's id, with a playable source (signed, good for hours); null when there is no such clip. Asked natively: Medal refuses a web page's requests. */
export async function getMedalClip(id: string): Promise<ChannelClip | null> {
  if (!isMedalClipId(id)) return null;
  return parseMedalClip(await call<unknown>("medal_clip", { id: id.slice(CLIP_PREFIX.length) }));
}
