/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug} is the website's own API. It
 * is the only source for the chatroom id (chat socket) and the HLS
 * `playback_url`; the official channels endpoint exposes neither.
 * Replace this module when Kick ships official equivalents.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import type { ChatRules } from "@/kick/chatRules";
import { parseSubscriberBadges, type SubscriberBadge } from "@/kick/subscriberBadges";
import { SOCIAL_PLATFORMS, socialLink, type SocialLink } from "@/kick/socials";
import { t } from "@/i18n";

export interface WebChannel {
  /** The channel's id (chat history is keyed by it, not by the chatroom). */
  channelId: number;
  chatroomId: number;
  /** Signed AWS IVS master playlist; tokens expire, so refetch on playback failure. */
  playbackUrl: string | null;
  live: boolean;
  /** Whether the live viewer count is public (it is unless the broadcaster hid it). */
  showViewCount: boolean;
  chatRules: ChatRules;
  about: ChannelAbout;
  /** The channel's own subscriber badges; empty means Kick's default icon. */
  subscriberBadges: SubscriberBadge[];
}

export interface RecentCategory {
  name: string;
  slug: string;
  /** Live viewers across Kick in this category. */
  viewers: number;
  /** Portrait (3:4) cover art. */
  imageUrl: string | null;
}

/** The "About" section under the stream. Every field is optional on Kick's side. */
export interface ChannelAbout {
  bio: string | null;
  followers: number | null;
  verified: boolean;
  bannerUrl: string | null;
  /** Shown in place of the video while the channel is offline. */
  offlineBannerUrl: string | null;
  socials: SocialLink[];
  /** Categories streamed recently, most recent first. */
  recentCategories: RecentCategory[];
  /** Of the current stream, when live. */
  language: string | null;
  tags: string[];
  mature: boolean;
}

const EMPTY_ABOUT: ChannelAbout = {
  bio: null,
  followers: null,
  verified: false,
  bannerUrl: null,
  offlineBannerUrl: null,
  socials: [],
  recentCategories: [],
  language: null,
  tags: [],
  mature: false,
};

const AboutSchema = z.object({
  followers_count: z.union([z.number(), z.string()]).nullish(),
  verified: z.boolean().nullish(),
  banner_image: z.object({ url: z.string().nullish() }).nullish(),
  offline_banner_image: z.object({ src: z.string().nullish() }).nullish(),
  recent_categories: z
    .array(
      z.object({
        name: z.string(),
        slug: z.string().regex(/^[\w-]{1,100}$/),
        viewers: z.number().nullish(),
        banner: z.object({ url: z.string().nullish() }).nullish(),
      }),
    )
    .nullish()
    .catch(null),
  user: z
    .object({
      bio: z.string().nullish(),
      instagram: z.string().nullish(),
      twitter: z.string().nullish(),
      youtube: z.string().nullish(),
      tiktok: z.string().nullish(),
      discord: z.string().nullish(),
      facebook: z.string().nullish(),
    })
    .nullish(),
  livestream: z
    .object({
      language: z.string().nullish(),
      tags: z.array(z.string()).nullish(),
      is_mature: z.boolean().nullish(),
    })
    .nullish(),
});

/** Images only from Kick's own hosts (the CSP allows nothing else anyway). */
function safeKickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

/** Parsed separately: a change here mustn't break playback or chat. */
export function parseAbout(raw: unknown): ChannelAbout {
  const parsed = AboutSchema.safeParse(raw);
  if (!parsed.success) return EMPTY_ABOUT;
  const { followers_count, verified, banner_image, offline_banner_image, recent_categories, user, livestream } = parsed.data;
  const followers = Number(followers_count);
  const handles: Record<(typeof SOCIAL_PLATFORMS)[number], string | null | undefined> = {
    instagram: user?.instagram,
    x: user?.twitter,
    youtube: user?.youtube,
    tiktok: user?.tiktok,
    discord: user?.discord,
    facebook: user?.facebook,
  };
  return {
    bio: user?.bio?.trim() || null,
    followers: followers_count != null && Number.isFinite(followers) && followers >= 0 ? followers : null,
    verified: verified ?? false,
    bannerUrl: safeKickImage(banner_image?.url),
    offlineBannerUrl: safeKickImage(offline_banner_image?.src),
    recentCategories: (recent_categories ?? []).slice(0, 8).map((c) => ({
      name: c.name,
      slug: c.slug,
      viewers: Math.max(0, c.viewers ?? 0),
      imageUrl: safeKickImage(c.banner?.url),
    })),
    socials: SOCIAL_PLATFORMS.map((p) => socialLink(p, handles[p])).filter((l): l is SocialLink => l !== null),
    language: livestream?.language?.trim() || null,
    tags: (livestream?.tags ?? [])
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12),
    mature: livestream?.is_mature ?? false,
  };
}

const WebChannelSchema = z.object({
  id: z.number(),
  chatroom: z.object({
    id: z.number(),
    followers_mode: z.boolean().nullish(),
    following_min_duration: z.number().nullish(),
    subscribers_mode: z.boolean().nullish(),
    emotes_mode: z.boolean().nullish(),
    slow_mode: z.boolean().nullish(),
    message_interval: z.number().nullish(),
  }),
  playback_url: z.string().nullish(),
  livestream: z.object({ is_live: z.boolean().nullish(), show_view_count: z.boolean().nullish() }).nullish(),
});

/** Only AWS IVS stream hosts are accepted; anything else is treated as "no stream". */
function safePlaybackUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".live-video.net") ? url.href : null;
  } catch {
    return null;
  }
}

// The chatroom embedded in /channels/{slug} is a stale copy (spajkk: slow mode "on" there, off on kick.com); /chatroom is what the site reads.
const LiveRulesSchema = z.object({
  slow_mode: z.object({ enabled: z.boolean().nullish(), message_interval: z.number().nullish() }).nullish(),
  subscribers_mode: z.object({ enabled: z.boolean().nullish() }).nullish(),
  followers_mode: z.object({ enabled: z.boolean().nullish(), min_duration: z.number().nullish() }).nullish(),
  emotes_mode: z.object({ enabled: z.boolean().nullish() }).nullish(),
});

export async function getLiveChatRules(slug: string): Promise<ChatRules | null> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/chatroom`, query: [], body: null, auth: "auto" },
  });
  const parsed = LiveRulesSchema.safeParse(raw);
  if (!parsed.success) return null;
  const live = parsed.data;
  const slowSeconds = live.slow_mode?.enabled ? (live.slow_mode.message_interval ?? 0) : 0;
  return {
    followersOnly: live.followers_mode?.enabled === true ? { minFollowMinutes: Math.max(0, live.followers_mode.min_duration ?? 0) } : null,
    subscribersOnly: live.subscribers_mode?.enabled === true,
    emotesOnly: live.emotes_mode?.enabled === true,
    slowModeSeconds: slowSeconds > 0 ? slowSeconds : null,
  };
}

export async function getWebChannel(slug: string): Promise<WebChannel> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}`, query: [], body: null, auth: "auto" },
  });
  const parsed = WebChannelSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Channel lookup returned an unexpected shape"));
  const { id, chatroom, playback_url, livestream } = parsed.data;
  const slowSeconds = chatroom.slow_mode ? (chatroom.message_interval ?? 0) : 0;
  return {
    channelId: id,
    chatroomId: chatroom.id,
    playbackUrl: safePlaybackUrl(playback_url),
    live: livestream != null && livestream.is_live !== false,
    // Like kick.com: shown unless the stream says otherwise.
    showViewCount: livestream?.show_view_count !== false,
    chatRules: {
      followersOnly: chatroom.followers_mode ? { minFollowMinutes: Math.max(0, chatroom.following_min_duration ?? 0) } : null,
      subscribersOnly: chatroom.subscribers_mode ?? false,
      // Embedded emotes_mode can be stale; live rules from /chatroom replace this once settled.
      emotesOnly: false,
      slowModeSeconds: slowSeconds > 0 ? slowSeconds : null,
    },
    about: parseAbout(raw),
    subscriberBadges: parseSubscriberBadges(raw),
  };
}

/** The master playlist has no CORS headers, so it's fetched by the native layer. */
export function fetchMasterPlaylist(url: string): Promise<string> {
  return call<string>("fetch_master_playlist", { url });
}
