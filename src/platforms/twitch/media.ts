/**
 * Twitch clips and past broadcasts from the web GQL (UNDOCUMENTED, anonymous), in the shapes the Kick channel media use, so the same
 * cards, clip overlay, clip window and video page show them. A Twitch clip's id is `twitch:<slug>`; its channel is a channel key.
 */
import { z } from "zod";
import type { ChannelClip, ChannelVideo, ClipPage, ClipSort } from "@/kick/unofficial/channelMedia";
import { channelKey, isTwitchLogin } from "@/lib/channelKey";
import { twitchGql, twitchGqlBatch } from "./gql";

const CLIP_PREFIX = "twitch:";
const CLIP_SLUG = /^[A-Za-z0-9_-]{5,100}$/;

/** The app's id of a Twitch clip; also what the clip window takes. */
export const twitchClipId = (slug: string) => CLIP_PREFIX + slug;

export function isTwitchClipId(id: string): boolean {
  return id.startsWith(CLIP_PREFIX) && CLIP_SLUG.test(id.slice(CLIP_PREFIX.length));
}

/** `clips.twitch.tv/<slug>` or `twitch.tv/<login>/clip/<slug>` → the app's clip id; null for any other link. */
export function twitchClipIdFromUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const segments = url.pathname.split("/").filter(Boolean);
  const slug =
    host === "clips.twitch.tv" && segments.length === 1
      ? segments[0]
      : host === "twitch.tv" && segments.length === 3 && segments[1] === "clip"
        ? segments[2]
        : undefined;
  return slug && CLIP_SLUG.test(slug) ? twitchClipId(slug) : null;
}

/** `twitch.tv/videos/<id>` → the video's id; null for any other link. */
export function twitchVideoIdFromUrl(link: string): number | null {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || !/^((www|m)\.)?twitch\.tv$/i.test(url.hostname)) return null;
    const match = /^\/videos\/(\d{1,15})\/?$/.exec(url.pathname);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

/** Twitch's own link to a clip, for "Copy link". */
export function twitchClipUrl(id: string): string {
  return `https://clips.twitch.tv/${id.slice(CLIP_PREFIX.length)}`;
}

const TOKEN_PARAMS = `params: { platform: "web", playerBackend: "mediaplayer", playerType: "site" }`;
const CLIP_FIELDS = `slug title viewCount createdAt durationSeconds thumbnailURL curator { login displayName } game { name } videoOffsetSeconds video { id }`;

const ClipNode = z.object({
  slug: z.string(),
  title: z.string(),
  viewCount: z.number(),
  createdAt: z.string().nullable(),
  durationSeconds: z.number(),
  thumbnailURL: z.string().nullable(),
  curator: z.object({ login: z.string(), displayName: z.string() }).nullable(),
  game: z.object({ name: z.string() }).nullable(),
  videoOffsetSeconds: z.number().nullable(),
  video: z.object({ id: z.string() }).nullable(),
});

const Token = z.object({ signature: z.string(), value: z.string() }).nullable();

const SingleClip = z.object({
  data: z.object({
    clip: ClipNode.extend({
      broadcaster: z.object({ login: z.string(), displayName: z.string() }).nullable(),
      playbackAccessToken: Token,
      videoQualities: z.array(z.object({ quality: z.string(), sourceURL: z.string() })).nullable(),
    }).nullable(),
  }),
});

function toClip(
  node: z.infer<typeof ClipNode>,
  sourceUrl: string,
  broadcaster: { login: string; displayName: string } | null,
): ChannelClip {
  return {
    id: twitchClipId(node.slug),
    title: node.title,
    thumbnailUrl: node.thumbnailURL,
    durationSeconds: node.durationSeconds,
    views: node.viewCount,
    createdAt: node.createdAt ? Date.parse(node.createdAt) || null : null,
    creator: node.curator?.displayName ?? null,
    category: node.game?.name ?? null,
    sourceUrl,
    channel: broadcaster?.displayName ?? null,
    channelKey: broadcaster ? channelKey("twitch", broadcaster.login) : undefined,
    livestreamId: node.video?.id ?? null,
    vodOffset: node.videoOffsetSeconds,
  };
}

/** The best quality's mp4 with the token it needs (it expires after about a day). */
export function parseTwitchClip(raw: unknown): ChannelClip | null {
  const parsed = SingleClip.safeParse(raw);
  const clip = parsed.success ? parsed.data.data.clip : null;
  const token = clip?.playbackAccessToken;
  const best = clip?.videoQualities?.slice().sort((a, b) => Number(b.quality) - Number(a.quality))[0];
  if (!clip || !token || !best || !best.sourceURL.startsWith("https://")) return null;
  const src = `${best.sourceURL}?${new URLSearchParams({ sig: token.signature, token: token.value })}`;
  return toClip(clip, src, clip.broadcaster);
}

/** One clip by the app's id, with a playable source; null when there is no such clip. */
export async function getTwitchClip(id: string): Promise<ChannelClip | null> {
  if (!isTwitchClipId(id)) return null;
  const query = `query Clip($slug: ID!) { clip(slug: $slug) { ${CLIP_FIELDS} broadcaster { login displayName } playbackAccessToken(${TOKEN_PARAMS}) { signature value } videoQualities { quality sourceURL } } }`;
  return parseTwitchClip(await twitchGql(query, { slug: id.slice(CLIP_PREFIX.length) }));
}

const ClipList = z.object({
  data: z.object({
    user: z
      .object({
        login: z.string(),
        displayName: z.string(),
        clips: z.object({ edges: z.array(z.object({ node: ClipNode })) }),
      })
      .nullable(),
  }),
});

/**
 * A channel's clips, or null when Twitch refused the list. Lists carry no playable source (each needs its own token), so
 * `sourceUrl` is empty: the overlay and the clip window look the clip up by id before playing it.
 */
export function parseTwitchClipList(raw: unknown): ChannelClip[] | null {
  const parsed = ClipList.safeParse(raw);
  if (!parsed.success) return null;
  const user = parsed.data.data.user;
  return user ? user.clips.edges.map((e) => toClip(e.node, "", user)) : [];
}

async function clipList(login: string, period: string): Promise<ChannelClip[]> {
  const query = `query Clips($login: String!) { user(login: $login) { login displayName clips(first: 100, criteria: { period: ${period}, sort: VIEWS_DESC }) { edges { node { ${CLIP_FIELDS} } } } } }`;
  const clips = parseTwitchClipList(await twitchGql(query, { login }));
  if (!clips) throw new Error("Twitch did not list the clips");
  return clips;
}

/**
 * The channel's 100 most viewed clips; "date" takes the most viewed of the last week (else month, else any time), newest first.
 * shortcut: one page only. Anonymous GQL refuses a cursor (integrity check) and sorting by date (server error), as of 2026-12-12.
 */
export async function getTwitchChannelClips(login: string, sort: ClipSort, _cursor: string | null): Promise<ClipPage> {
  if (!isTwitchLogin(login)) return { clips: [], nextCursor: null };
  if (sort === "view") return { clips: await clipList(login, "ALL_TIME"), nextCursor: null };
  let clips: ChannelClip[] = [];
  for (const period of ["LAST_WEEK", "LAST_MONTH", "ALL_TIME"]) {
    clips = await clipList(login, period);
    if (clips.length > 0) break;
  }
  return { clips: clips.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)), nextCursor: null };
}

const VideoList = z.object({
  data: z.object({
    user: z
      .object({
        videos: z.object({
          edges: z.array(
            z.object({
              node: z.object({
                id: z.string(),
                title: z.string().nullable(),
                lengthSeconds: z.number(),
                previewThumbnailURL: z.string().nullable(),
                createdAt: z.string().nullable(),
                viewCount: z.number(),
                game: z.object({ name: z.string() }).nullable(),
              }),
            }),
          ),
        }),
      })
      .nullable(),
  }),
});

export function parseTwitchVideos(raw: unknown): ChannelVideo[] {
  const parsed = VideoList.safeParse(raw);
  const user = parsed.success ? parsed.data.data.user : null;
  return (user?.videos.edges ?? []).map(({ node }) => ({
    id: Number(node.id),
    title: node.title ?? "",
    // Twitch shows a "processing" picture until the broadcast ends.
    thumbnailUrl: node.previewThumbnailURL?.includes("/_404/") ? null : node.previewThumbnailURL,
    fallbackThumbnailUrl: null,
    durationSeconds: node.lengthSeconds,
    startedAt: node.createdAt ? Date.parse(node.createdAt) || null : null,
    views: node.viewCount,
    category: node.game?.name ?? null,
    sourceUrl: null,
    recordingId: null,
    subOnly: false,
  }));
}

/** The channel's past broadcasts, newest first. shortcut: the latest 100 only, page with the last edge's cursor if anyone needs more. */
export async function getTwitchVideos(login: string): Promise<ChannelVideo[]> {
  if (!isTwitchLogin(login)) return [];
  const query = `query Videos($login: String!) { user(login: $login) { videos(first: 100, type: ARCHIVE, sort: TIME) { edges { node { id title lengthSeconds previewThumbnailURL(width: 640, height: 360) createdAt viewCount game { name } } } } } }`;
  return markSubOnly(parseTwitchVideos(await twitchGql(query, { login })));
}

/** `forbidden` value of a sub-only VOD. */
export const SUB_ONLY = "subscribers";

/**
 * A sub-only VOD gets a token that is not "forbidden" but lists its qualities as restricted; the playlist then answers 403.
 * shortcut: source and audio-only both restricted counts as sub-only; a channel restricting just those two would be flagged wrongly.
 */
function isSubOnlyToken(value: string): boolean {
  try {
    const restricted = (JSON.parse(value) as { chansub?: { restricted_bitrates?: string[] } }).chansub?.restricted_bitrates ?? [];
    return restricted.includes("chunked") && restricted.includes("audio_only");
  } catch {
    return false;
  }
}

/** The GQL array batch takes 30 queries (100 is refused). */
const TOKEN_BATCH = 30;

/** Marks the sub-only broadcasts: one playback token each, in a few batched requests. A failed batch leaves its videos unmarked. */
async function markSubOnly(videos: ChannelVideo[]): Promise<ChannelVideo[]> {
  const subOnly = new Set<number>();
  const batches: ChannelVideo[][] = [];
  for (let i = 0; i < videos.length; i += TOKEN_BATCH) batches.push(videos.slice(i, i + TOKEN_BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      const queries = batch.map((v) => `query { videoPlaybackAccessToken(id: "${v.id}", ${TOKEN_PARAMS}) { value } }`);
      try {
        const answers = await twitchGqlBatch(queries);
        answers.forEach((answer, i) => {
          const value = (answer as { data?: { videoPlaybackAccessToken?: { value?: string } | null } })?.data?.videoPlaybackAccessToken
            ?.value;
          const video = batch[i];
          if (video && value && isSubOnlyToken(value)) subOnly.add(video.id);
        });
      } catch {
        // Not marked: the video's own page still says why it won't play.
      }
    }),
  );
  return videos.map((v) => (subOnly.has(v.id) ? { ...v, subOnly: true } : v));
}

/** The past broadcast's master playlist (Usher), or why it can't play. */
export async function twitchVideoSource(id: number): Promise<{ src: string } | { forbidden: string }> {
  const query = `query Vod($id: ID!) { videoPlaybackAccessToken(id: $id, ${TOKEN_PARAMS}) { signature value } }`;
  const raw = (await twitchGql(query, { id: String(id) })) as {
    data?: { videoPlaybackAccessToken?: { signature?: string; value?: string } | null };
  };
  const token = raw.data?.videoPlaybackAccessToken;
  if (!token?.signature || !token.value) return { forbidden: "" };
  const auth = (JSON.parse(token.value) as { authorization?: { forbidden?: boolean; reason?: string } }).authorization;
  if (auth?.forbidden) return { forbidden: auth.reason ?? "" };
  if (isSubOnlyToken(token.value)) return { forbidden: SUB_ONLY };
  const params = new URLSearchParams({
    sig: token.signature,
    token: token.value,
    allow_source: "true",
    allow_audio_only: "true",
    player_backend: "mediaplayer",
    playlist_include_framerate: "true",
    p: String(Math.floor(Math.random() * 10_000_000)),
  });
  return { src: `https://usher.ttvnw.net/vod/${id}.m3u8?${params}` };
}

const VideoInfo = z.object({
  data: z.object({
    video: z
      .object({
        id: z.string(),
        title: z.string().nullable(),
        lengthSeconds: z.number(),
        createdAt: z.string().nullable(),
        viewCount: z.number(),
        game: z.object({ name: z.string() }).nullable(),
        owner: z.object({ login: z.string() }).nullable(),
      })
      .nullable(),
  }),
});

/** One past broadcast and whose it is; null when there is no such video. */
export async function getTwitchVideo(id: number): Promise<(ChannelVideo & { login: string }) | null> {
  const query = `query Video($id: ID!) { video(id: $id) { id title lengthSeconds createdAt viewCount game { name } owner { login } } }`;
  const parsed = VideoInfo.safeParse(await twitchGql(query, { id: String(id) }));
  const video = parsed.success ? parsed.data.data.video : null;
  if (!video?.owner) return null;
  return {
    id: Number(video.id),
    title: video.title ?? "",
    thumbnailUrl: null,
    fallbackThumbnailUrl: null,
    durationSeconds: video.lengthSeconds,
    startedAt: video.createdAt ? Date.parse(video.createdAt) || null : null,
    views: video.viewCount,
    category: video.game?.name ?? null,
    sourceUrl: null,
    recordingId: null,
    subOnly: false,
    login: video.owner.login,
  };
}
