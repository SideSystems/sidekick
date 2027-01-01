/**
 * UNDOCUMENTED: the kick.com website's follow API. Requires the website
 * session (see src-tauri/src/web_session.rs) — Kick rejects OAuth tokens here.
 *   GET    /api/v2/channels/followed?cursor=N   → { channels: [...], nextCursor }
 *   POST   /api/v2/channels/{slug}/follow     (behind Kasada: see setKickFollow)
 *   DELETE /api/v2/channels/{slug}/follow
 *   PUT    /api/v2/user/channels/{slug}/notifications  {"enabled"}  (the bell of a followed channel)
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError, toKickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface KickFollow {
  slug: string;
  name: string;
  avatarUrl: string | null;
}

const FollowedSchema = z.object({
  channels: z.array(
    z.object({
      channel_slug: z.string(),
      user_username: z.string().nullish(),
      profile_picture: z.string().nullish(),
    }),
  ),
  nextCursor: z.number().nullish(),
});

/** Guards against a cursor that never ends. */
const MAX_PAGES = 40;

function webUserRequest(method: "GET" | "POST" | "DELETE", path: string, query: Array<[string, string]> = []) {
  return call<unknown>("kick_request", { request: { api: "web", method, path, query, body: null, auth: "user" } });
}

/** A page refused for the rate limit is asked again after Kick's wait, this many times, instead of failing the whole sync. */
const PAGE_RETRIES = 3;
const DEFAULT_WAIT_SECS = 5;

/**
 * One page of the follow list. Kick limits the pages that follow each other at once; without this a 429 on page 2 threw away
 * page 1 and the sync started over from the top, into the same limit.
 */
async function followedPage(query: Array<[string, string]>): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await webUserRequest("GET", "/api/v2/channels/followed", query);
    } catch (error) {
      const kick = toKickError(error);
      if (kick.kind !== "rate_limited" || attempt >= PAGE_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, (kick.retryAfterSecs ?? DEFAULT_WAIT_SECS) * 1000));
    }
  }
}

function kickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

/** `onPage` gets everything loaded so far after each page, so callers can show the list while the rest loads. */
export async function getKickFollows(onPage?: (soFar: readonly KickFollow[]) => void): Promise<KickFollow[]> {
  const follows = new Map<string, KickFollow>();
  let cursor: number | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const raw = await followedPage(cursor === null ? [] : [["cursor", String(cursor)]]);
    const parsed = FollowedSchema.safeParse(raw);
    if (!parsed.success) throw new KickError("invalid_response", t("Kick's follow list returned an unexpected shape"));
    const before = follows.size;
    for (const channel of parsed.data.channels) {
      const slug = channel.channel_slug.toLowerCase();
      follows.set(slug, { slug, name: channel.user_username ?? slug, avatarUrl: kickImage(channel.profile_picture) });
    }
    if (follows.size > before) onPage?.([...follows.values()]);
    const next = parsed.data.nextCursor ?? null;
    // Stop when a page adds nothing new or the cursor stops advancing.
    if (next === null || next === cursor || follows.size === before) break;
    cursor = next;
  }
  return [...follows.values()];
}

/**
 * Kick guards follow and unfollow with its bot check (Kasada), which answers a plain request with 429 however long one waits, so
 * these go out from a hidden kick.com window (src-tauri/src/kick_follow.rs). A 429 still means the bot check said no, not a limit.
 */
export async function setKickFollow(slug: string, following: boolean): Promise<void> {
  try {
    await call<void>("kick_set_follow", { slug, following });
  } catch (error) {
    if (toKickError(error).kind !== "rate_limited") throw error;
    throw new KickError("unknown", t("Kick's bot check refused it. Try again in a moment, or do it on kick.com."));
  }
}

/** The bell next to a followed channel: whether Kick notifies the account (its phone app too) when the channel goes live. */
export async function setKickNotifications(slug: string, enabled: boolean): Promise<void> {
  await call<unknown>("kick_request", {
    request: { api: "web", method: "PUT", path: `/api/v2/user/channels/${slug}/notifications`, query: [], body: { enabled }, auth: "user" },
  });
}
