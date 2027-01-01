/**
 * UNDOCUMENTED: kick.com/emotes/{slug} — the sets Kick's own picker shows:
 * the channel's emotes, the viewer's other sub sets and collectibles (with
 * the website session), Global and Emojis. /api/v2/channels/{slug}/me tells
 * whether the viewer may use the channel's sub-only emotes.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import type { Emote, EmoteSet } from "@/kick/emotes";
import { toKickError } from "@/kick/errors";
import { logInfo } from "@/lib/logger";

const KickEmoteSchema = z.object({
  id: z.number(),
  name: z.string().regex(/^[\w-]{1,64}$/),
  subscribers_only: z.boolean().nullish(),
});

const KickSetSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: z.string().nullish(),
  slug: z.string().nullish(),
  emotes: z.array(z.unknown()),
  user: z.object({ username: z.string().nullish(), profile_pic: z.string().nullish() }).nullish(),
});

const ChannelMeSchema = z.object({
  subscription: z.unknown().nullish(),
  is_broadcaster: z.boolean().nullish(),
  is_moderator: z.boolean().nullish(),
  has_notifications: z.unknown().nullish(),
  channel_roles: z
    .object({ is_broadcaster: z.boolean().nullish(), is_moderator: z.boolean().nullish(), is_staff_member: z.boolean().nullish() })
    .nullish(),
  banned: z.object({ expires_at: z.string().nullish(), permanent: z.boolean().nullish() }).nullish(),
  celebrations: z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]),
        type: z.string().nullish(),
        deferred: z.boolean().nullish(),
        metadata: z.object({ total_months: z.number().nullish() }).nullish(),
      }),
    )
    .nullish(),
});

/** The current channel's own set, so the picker can place it first. */
export const KICK_CHANNEL_SET_ID = "kick:channel";

export function kickEmoteUrl(id: number): string {
  return `https://files.kick.com/emotes/${id}/fullsize`;
}

function safeKickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Sets in Kick's picker order: this channel, the viewer's other subs,
 * Collectibles, Global, Emojis. Sub-only emotes of this channel are locked
 * unless `canUseChannelSubs`; other channels' sets only appear for subscribers.
 */
export function parseKickEmoteSets(raw: unknown, slug: string, canUseChannelSubs: boolean): EmoteSet[] {
  if (!Array.isArray(raw)) return [];
  const current: EmoteSet[] = [];
  const subs: EmoteSet[] = [];
  const global: EmoteSet[] = [];
  for (const item of raw) {
    const parsed = KickSetSchema.safeParse(item);
    if (!parsed.success) continue;
    const set = parsed.data;
    const isChannel = Boolean(set.user && set.slug);
    const isCurrent = isChannel && set.slug?.toLowerCase() === slug.toLowerCase();
    const emotes: Emote[] = set.emotes.flatMap((e) => {
      const emote = KickEmoteSchema.safeParse(e);
      if (!emote.success) return [];
      const { id, name, subscribers_only } = emote.data;
      // Other channels' sub emotes are listed only because the viewer is subscribed there.
      const locked = Boolean(subscribers_only) && isCurrent && !canUseChannelSubs;
      if (isChannel && !isCurrent && !subscribers_only) return [];
      const url = kickEmoteUrl(id);
      return [{ name, url, previewUrl: url, source: "kick" as const, zeroWidth: false, kickId: id, locked }];
    });
    if (emotes.length === 0) continue;
    const label = isChannel ? (set.user?.username ?? set.slug ?? "Channel") : (set.name ?? String(set.id));
    const result: EmoteSet = {
      id: isCurrent ? KICK_CHANNEL_SET_ID : `kick:${String(set.id)}`,
      label: set.id === "Emoji" ? "Emojis" : label,
      source: "kick",
      iconUrl: isChannel ? safeKickImage(set.user?.profile_pic) : null,
      emotes,
    };
    if (isCurrent) current.push(result);
    else if (isChannel) subs.push(result);
    else if (set.name === "Collectibles" || set.id === "Collectibles") subs.push(result);
    else global.push(result);
  }
  return [...current, ...subs, ...global];
}

export function parseSubAccess(raw: unknown): boolean {
  const parsed = ChannelMeSchema.safeParse(raw);
  if (!parsed.success) return false;
  const { subscription, is_broadcaster, channel_roles } = parsed.data;
  // The broadcaster is marked at the top level or under channel_roles (parseModerator reads both), and has no subscription to their own channel.
  return (
    Boolean(subscription) || Boolean(is_broadcaster) || Boolean(channel_roles?.is_broadcaster) || Boolean(channel_roles?.is_staff_member)
  );
}

/** Moderators and the broadcaster get a higher chat rate limit. */
export function parseModerator(raw: unknown): boolean {
  const parsed = ChannelMeSchema.safeParse(raw);
  if (!parsed.success) return false;
  const { is_broadcaster, is_moderator, channel_roles } = parsed.data;
  return Boolean(is_broadcaster || is_moderator || channel_roles?.is_broadcaster || channel_roles?.is_moderator);
}

/** A timeout (ends at `expiresAt`) or a permanent ban in this chat. */
export interface ChatBan {
  permanent: boolean;
  expiresAt: number | null;
}

export interface ChannelMe {
  /** May use this channel's sub-only emotes. */
  subAccess: boolean;
  /** Total months subscribed to this channel (0 when not subscribed). */
  subMonths: number;
  moderator: boolean;
  /** Set while timed out or banned here. */
  ban: ChatBan | null;
  /** The viewer's own sub anniversary that Kick offers to share in chat, if one is waiting. */
  celebration: SubCelebration | null;
  /** Kick notifies the account (phone, e-mail) about this channel; null when signed out of kick.com. */
  notifications: boolean | null;
}

/** Like kick.com: a missing value is off, so the bell stays and can be turned on again. */
export function parseNotifications(raw: unknown): boolean {
  return Boolean(ChannelMeSchema.safeParse(raw).data?.has_notifications);
}

export function parseSubMonths(raw: unknown): number {
  const sub = ChannelMeSchema.safeParse(raw).data?.subscription;
  if (!sub || typeof sub !== "object") return 0;
  const duration = (sub as { duration?: unknown }).duration;
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0 ? Math.floor(duration) : 0;
}

export interface SubCelebration {
  id: string;
  months: number;
  /** The viewer chose "later": Kick keeps it, the card shows small. */
  deferred: boolean;
}

export function parseCelebration(raw: unknown): SubCelebration | null {
  const waiting = ChannelMeSchema.safeParse(raw).data?.celebrations?.find((c) => c.type === "subscription_renewed");
  if (!waiting) return null;
  return {
    id: String(waiting.id),
    months: Math.max(1, Math.floor(waiting.metadata?.total_months ?? 1)),
    deferred: waiting.deferred === true,
  };
}

export function parseBan(raw: unknown, now: number = Date.now()): ChatBan | null {
  const banned = ChannelMeSchema.safeParse(raw).data?.banned;
  if (!banned) return null;
  if (banned.permanent) return { permanent: true, expiresAt: null };
  const expiresAt = banned.expires_at ? Date.parse(banned.expires_at) : NaN;
  // A timeout that has run out is no ban (Kick may keep sending the old record).
  return Number.isFinite(expiresAt) && expiresAt > now ? { permanent: false, expiresAt } : null;
}

/** The viewer's standing in a channel; all false when signed out. */
export async function getChannelMe(slug: string): Promise<ChannelMe> {
  try {
    const raw = await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/me`, query: [], body: null, auth: "user" },
    });
    const me = {
      subAccess: parseSubAccess(raw),
      subMonths: parseSubMonths(raw),
      moderator: parseModerator(raw),
      ban: parseBan(raw),
      celebration: parseCelebration(raw),
      notifications: parseNotifications(raw),
    };
    logInfo(
      `me: ${slug} moderator=${me.moderator} subAccess=${me.subAccess} ban=${me.ban ? (me.ban.permanent ? "permanent" : `timeout until ${new Date(me.ban.expiresAt ?? 0).toISOString()}`) : "none"}`,
    );
    return me;
  } catch (e) {
    logInfo(`me: ${slug} failed: ${toKickError(e).kind}${toKickError(e).status ? ` ${toKickError(e).status}` : ""}`);
    // Signed out of kick.com: nothing is allowed. Any other failure (network, Kick hiccup) must not
    // pass for "not a moderator": it throws, so the query keeps what it knew and tries again.
    const kind = toKickError(e).kind;
    if (kind === "web_session_required" || kind === "unauthorized")
      return { subAccess: false, subMonths: 0, moderator: false, ban: null, celebration: null, notifications: null };
    throw e;
  }
}

export async function getKickEmoteSets(slug: string, canUseChannelSubs: boolean): Promise<EmoteSet[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/emotes/${slug}`, query: [], body: null, auth: "auto" },
  });
  return parseKickEmoteSets(raw, slug, canUseChannelSubs);
}
