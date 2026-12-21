/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug}/users/{username} — what
 * Kick's own user card shows: avatar, badges, follow and subscription age.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import type { ChatBadge } from "@/kick/types";
import { parseBan, type ChatBan } from "./kickEmotes";
import { t } from "@/i18n";

export interface ChannelUser {
  id: number;
  username: string;
  slug: string;
  avatarUrl: string | null;
  badges: ChatBadge[];
  /** ms since epoch; null when not following. */
  followingSince: number | null;
  /** Months subscribed (0 when not subscribed). */
  subscribedMonths: number;
  accountCreated: number | null;
  role: "owner" | "moderator" | "staff" | null;
  /** Set while they are timed out (with the end) or banned in this chat. */
  ban: ChatBan | null;
}

const Schema = z.object({
  id: z.number(),
  username: z.string(),
  slug: z.string(),
  profile_pic: z.string().nullish(),
  is_staff: z.boolean().nullish(),
  is_channel_owner: z.boolean().nullish(),
  is_moderator: z.boolean().nullish(),
  badges_v2: z.array(z.object({ name: z.string(), image_url: z.string().nullish() })).nullish(),
  following_since: z.string().nullish(),
  created_at: z.string().nullish(),
  subscribed_for: z.number().nullish(),
  banned: z.unknown().nullish(),
});

function kickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

function date(value: string | null | undefined): number | null {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

export function parseChannelUser(raw: unknown): ChannelUser {
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("User card returned an unexpected shape"));
  const u = parsed.data;
  return {
    id: u.id,
    username: u.username,
    slug: u.slug,
    avatarUrl: kickImage(u.profile_pic),
    badges: (u.badges_v2 ?? []).flatMap((b) => {
      const imageUrl = kickImage(b.image_url);
      return imageUrl ? [{ name: b.name, imageUrl }] : [];
    }),
    followingSince: date(u.following_since),
    subscribedMonths: Math.max(0, u.subscribed_for ?? 0),
    accountCreated: date(u.created_at),
    role: u.is_channel_owner ? "owner" : u.is_moderator ? "moderator" : u.is_staff ? "staff" : null,
    ban: parseBan(raw),
  };
}

export async function getChannelUser(slug: string, username: string): Promise<ChannelUser> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/users/${username}`, query: [], body: null, auth: "auto" },
  });
  return parseChannelUser(raw);
}
