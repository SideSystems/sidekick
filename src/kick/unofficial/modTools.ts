/**
 * UNDOCUMENTED: what a moderator can do on kick.com that the public API has no endpoint for,
 * with the website session (found in kick.com's JS):
 * - DELETE /api/v2/chatrooms/{chatroom id}/messages/{id}: delete a message;
 * - POST /api/v2/channels/{slug}/chat-commands {"command": "clear"}: clear the chat; {"command": "host", "parameter": username}: raid a channel;
 * - POST /api/v2/channels/{slug}/polls and DELETE …/polls: start and end a poll;
 * - POST /api/v2/channels/{slug}/predictions and PATCH …/predictions/{id}: start a prediction
 *   and lock, resolve or cancel it.
 * - PATCH /api/v2/channels/{slug}/stream-info {"category_id"}: change the live stream's category;
 *   {"stream_title"}: change its title.
 * - PUT /api/internal/v1/channels/{slug}/chatroom/settings: kick.com's chat commands still send it, but since 2026-11 it answers
 *   200 and changes nothing; the chat modes go to web.kick.com chat/settings below instead.
 * - web.kick.com/api/v1/channels/{channel id}/…, as the creator dashboard sends them (bodies copied from its requests):
 *   GET and PATCH chat/settings {"minimum_account_age": {"enabled", "duration_seconds"}}, and the same for "slow_mode",
 *   "emotes_only_mode", "followers_only_mode" and "subscribers_only_mode" (the chat modes); GET and PUT chat/banned-words
 *   {"additions": [{"word", "permission": "PUBLIC"}], "removals": [same]}; PATCH settings {"show_view_count"}.
 * - GET /api/internal/v1/chatrooms/{chatroom id}/events: the moderators' action feed (what the dashboard's Mod Actions shows).
 * - GET /api/internal/v1/channels/{slug}/events: the channel's activity feed (follows, subs, gifts, raids, rewards).
 * - GET /api/internal/v1/channels/{slug}/community/moderators: who moderates a channel.
 * - GET /api/internal/v1/user/moderators: the channels the account moderates (the dashboard's channel switcher).
 * - GET /api/v2/channels/{slug}/stream-info: title, language, mature flag, category with its banner, and tags.
 * The request bodies were read from the code, so they are strict on our side too (see kick/bodies.rs).
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

type Method = "POST" | "PATCH" | "DELETE" | "PUT";

async function web(method: Method, path: string, body: unknown = null): Promise<void> {
  await call("kick_request", { request: { api: "web", method, path, query: [], body, auth: "user" } });
}

/** Moves the live stream to a category (by its id, which `getCategory` gives). Kick refuses it while the channel is offline. */
export function setStreamCategory(slug: string, categoryId: number): Promise<void> {
  return web("PATCH", `/api/v2/channels/${slug}/stream-info`, { category_id: categoryId });
}

/** Changes the live stream's title. Kick refuses it while the channel is offline. */
export function setStreamTitle(slug: string, title: string): Promise<void> {
  return web("PATCH", `/api/v2/channels/${slug}/stream-info`, { stream_title: title });
}

/** A change to the chat's modes, as Kick's chat commands send it: one mode at a time. */
export type ChatModeChange =
  | { slow_mode: { enabled: boolean; duration_seconds: number } }
  | { emotes_only_mode: { enabled: boolean } }
  | { followers_only_mode: { enabled: boolean; duration_seconds: number } }
  | { subscribers_only_mode: { enabled: boolean } };

/** PATCH web.kick.com …/chat/settings, as the creator dashboard does: the old PUT …/chatroom/settings answers 200 and changes nothing. */
export async function setChatMode(channelId: number, change: ChatModeChange): Promise<void> {
  await dashboard("PATCH", `/api/v1/channels/${channelId}/chat/settings`, change);
}

export interface BannedUser {
  id: number;
  username: string;
  bannedBy: string | null;
  /** ms since epoch. */
  bannedAt: number | null;
  /** When a timeout ends; null for a permanent ban. */
  expiresAt: number | null;
  permanent: boolean;
  reason: string | null;
}

const BanEntry = z.object({
  banned_user: z.object({ id: z.number(), username: z.string() }),
  banned_by: z.object({ username: z.string() }).nullish(),
  ban: z.object({
    banned_at: z.string().nullish(),
    expires_at: z.string().nullish(),
    permanent: z.boolean().nullish(),
    reason: z.string().nullish(),
  }),
});

const time = (value: string | null | undefined): number | null => {
  const ms = value ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
};

/** Kick's ban list (an array, or `{data: [...]}`), newest ban first; entries of another shape are skipped. */
export function parseBans(raw: unknown): BannedUser[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "object" && raw !== null && Array.isArray((raw as { data?: unknown }).data)
      ? (raw as { data: unknown[] }).data
      : [];
  return list
    .flatMap((item) => {
      const parsed = BanEntry.safeParse(item);
      if (!parsed.success) return [];
      const { banned_user, banned_by, ban } = parsed.data;
      const permanent = ban.permanent ?? false;
      return [
        {
          id: banned_user.id,
          username: banned_user.username,
          bannedBy: banned_by?.username ?? null,
          bannedAt: time(ban.banned_at),
          expiresAt: permanent ? null : time(ban.expires_at),
          permanent,
          reason: ban.reason?.trim() || null,
        },
      ];
    })
    .sort((a, b) => (b.bannedAt ?? 0) - (a.bannedAt ?? 0));
}

export async function listBans(slug: string): Promise<BannedUser[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/bans`, query: [], body: null, auth: "user" },
  });
  return parseBans(raw);
}

export function deleteMessage(chatroomId: number, messageId: string): Promise<void> {
  return web("DELETE", `/api/v2/chatrooms/${chatroomId}/messages/${messageId}`);
}

/** Bans (no `minutes`) or times out (`minutes`) by name, the way kick.com's own moderators do. */
export function banByName(slug: string, username: string, options: { minutes?: number; reason?: string } = {}): Promise<void> {
  const { minutes, reason } = options;
  return web("POST", `/api/v2/channels/${slug}/bans`, {
    banned_username: username,
    permanent: minutes === undefined,
    ...(minutes === undefined ? {} : { duration: minutes }),
    ...(reason ? { reason } : {}),
  });
}

/** Lifts a ban or ends a timeout by name, the way kick.com does it. */
export function unbanByName(slug: string, username: string): Promise<void> {
  return web("DELETE", `/api/v2/channels/${slug}/bans/${username}`);
}

/** Pins a message for `durationSeconds` (kick.com uses 20 minutes); `source` is the message as Kick sent it. */
export function pinMessage(slug: string, source: Record<string, unknown>, durationSeconds: number): Promise<void> {
  return web("POST", `/api/v2/channels/${slug}/pinned-message`, { message: source, duration: durationSeconds });
}

export function unpinMessage(slug: string): Promise<void> {
  return web("DELETE", `/api/v2/channels/${slug}/pinned-message`);
}

export function clearChat(slug: string): Promise<void> {
  return web("POST", `/api/v2/channels/${slug}/chat-commands`, { command: "clear" });
}

/** The dashboard's own settings API (web.kick.com), by channel id, with the website session. */
async function dashboard<T = unknown>(method: "GET" | "PATCH" | "PUT", path: string, body: unknown = null): Promise<T> {
  return call<T>("kick_request", { request: { api: "webapp", method, path, query: [], body, auth: "user" } });
}

/** What Kick's chat settings say now. A field the reply lacks is `undefined`, so the caller keeps what it knew. */
export interface ChatSettings {
  followersOnly?: boolean;
  subscribersOnly?: boolean;
  emotesOnly?: boolean;
  slowMode?: boolean;
  accountAge?: { enabled: boolean; seconds: number };
}

const Toggle = z.object({ enabled: z.boolean().nullish(), duration_seconds: z.number().nullish() }).nullish();
const ChatSettingsSchema = z.object({
  followers_only_mode: Toggle,
  subscribers_only_mode: Toggle,
  emotes_only_mode: Toggle,
  slow_mode: Toggle,
  minimum_account_age: Toggle,
});

/** GET …/chat/settings: the reply may come bare or wrapped in `data`. */
export async function getChatSettings(channelId: number): Promise<ChatSettings> {
  const raw = await dashboard<unknown>("GET", `/api/v1/channels/${channelId}/chat/settings`);
  const inner = raw && typeof raw === "object" && "data" in raw ? (raw as { data: unknown }).data : raw;
  const parsed = ChatSettingsSchema.safeParse(inner);
  if (!parsed.success) return {};
  const s = parsed.data;
  const age = s.minimum_account_age;
  return {
    followersOnly: s.followers_only_mode?.enabled ?? undefined,
    subscribersOnly: s.subscribers_only_mode?.enabled ?? undefined,
    emotesOnly: s.emotes_only_mode?.enabled ?? undefined,
    slowMode: s.slow_mode?.enabled ?? undefined,
    accountAge: age?.enabled == null ? undefined : { enabled: age.enabled, seconds: age.duration_seconds ?? 0 },
  };
}

/** Only accounts at least this old may chat (`seconds` is ignored when `enabled` is false). */
export function setMinimumAccountAge(channelId: number, enabled: boolean, seconds: number): Promise<void> {
  const minimum_account_age = enabled ? { enabled, duration_seconds: seconds } : { enabled };
  return dashboard("PATCH", `/api/v1/channels/${channelId}/chat/settings`, { minimum_account_age });
}

const BannedWordsSchema = z.object({ data: z.object({ words: z.array(z.object({ word: z.string() })).nullish() }).nullish() });

export async function getBannedWords(channelId: number): Promise<string[]> {
  const raw = await dashboard<unknown>("GET", `/api/v1/channels/${channelId}/chat/banned-words`);
  const parsed = BannedWordsSchema.safeParse(raw);
  return parsed.success ? (parsed.data.data?.words ?? []).map((w) => w.word) : [];
}

/** Adds and removes banned words in one call, the way the dashboard sends it. */
export function editBannedWords(channelId: number, change: { add?: string[]; remove?: string[] }): Promise<void> {
  const entry = (word: string) => ({ word, permission: "PUBLIC" });
  return dashboard("PUT", `/api/v1/channels/${channelId}/chat/banned-words`, {
    additions: (change.add ?? []).map(entry),
    removals: (change.remove ?? []).map(entry),
  });
}

/** Whether the live viewer count is shown to everyone. Only the broadcaster may change it. */
export function setShowViewCount(channelId: number, show: boolean): Promise<void> {
  return dashboard("PATCH", `/api/v1/channels/${channelId}/settings`, { show_view_count: show });
}

/** One line of the moderators' action feed. Every name is optional: Kick's events differ in what they carry. */
export interface ModEvent {
  type: string;
  /** ms since epoch. */
  at: number;
  /** The moderator who did it. */
  by: string | null;
  /** The chatter the action was about, or the banned word, poll title or new stream title. */
  subject: string | null;
  /** A timeout's length in minutes. */
  minutes: number | null;
  /** A language code or a category name, when the event has one. */
  extra: string | null;
}

const name = (value: unknown): string | null => {
  const username = (value as { username?: unknown } | null | undefined)?.username;
  return typeof username === "string" ? username : null;
};
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

/** GET /api/internal/v1/chatrooms/{id}/events: what the moderators did lately, newest first. */
export async function getModEvents(chatroomId: number): Promise<ModEvent[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/internal/v1/chatrooms/${chatroomId}/events`, query: [], body: null, auth: "user" },
  });
  const events = (raw as { data?: { events?: unknown } } | null)?.data?.events;
  if (!Array.isArray(events)) return [];
  return events.flatMap((entry: unknown): ModEvent[] => {
    const e = entry as { created_at?: unknown; event_type?: unknown; event_data?: Record<string, unknown> | null };
    const data = e.event_data ?? {};
    const type = text(e.event_type);
    const at = typeof e.created_at === "string" ? Date.parse(e.created_at) : NaN;
    if (!type || Number.isNaN(at)) return [];
    const duration = Number((data.ban as { duration?: unknown } | undefined)?.duration);
    const category = (data.category as { name?: unknown } | undefined)?.name;
    // An unban request: `user` is the viewer who asked, `moderator` (once resolved) who decided.
    if (type.startsWith("UnbanRequest"))
      return [{ type, at, by: name(data.moderator), subject: name(data.user), minutes: null, extra: null }];
    return [
      {
        type,
        at,
        by: name(data.user) ?? name(data.moderator),
        subject:
          name(data.banned) ??
          text(data.word) ??
          text((data.poll as { title?: unknown } | undefined)?.title) ??
          text(data.title) ??
          name(data.user),
        minutes: Number.isFinite(duration) && duration > 0 ? duration : null,
        extra: text(data.iso) ?? text(category) ?? text(data.category_name),
      },
    ];
  });
}

/** One line of the channel's activity feed (follows, subs, gifts, raids, rewards, first messages). */
export interface ActivityEvent {
  type: string;
  /** ms since epoch. */
  at: number;
  /** Who did it: the follower, subscriber, gifter, raiding channel or chatter. */
  user: string | null;
  /** Months subscribed, viewers raiding, Kicks sent or gifted subs, as a number. */
  count: number | null;
  /** A reward's title or a Kicks gift's name. */
  detail: string | null;
  /** The people who got a gifted sub. */
  recipients: string[];
}

const ACTIVITY_TYPES = [
  "FollowerAdded",
  "SubscriptionCreated",
  "SubscriptionRenewed",
  "SubscriptionGifted",
  "HostReceived",
  "CelebrationConsumed",
  "RedeemedReward",
  "KicksGifted",
  "FirstTimeChatter",
];

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** GET /api/internal/v1/channels/{slug}/events: what happened on the channel lately, newest first. Goal events are left out. */
export async function getChannelActivity(slug: string): Promise<ActivityEvent[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/internal/v1/channels/${slug}/events`, query: [], body: null, auth: "user" },
  });
  const events = (raw as { data?: { events?: unknown } } | null)?.data?.events;
  if (!Array.isArray(events)) return [];
  return events.flatMap((entry: unknown): ActivityEvent[] => {
    const e = entry as { created_at?: unknown; event_type?: unknown; event_data?: Record<string, unknown> | null };
    const data = e.event_data ?? {};
    const type = text(e.event_type);
    const at = typeof e.created_at === "string" ? Date.parse(e.created_at) : NaN;
    if (!type || !ACTIVITY_TYPES.includes(type) || Number.isNaN(at)) return [];
    const gifted = Array.isArray(data.gifted_users) ? data.gifted_users.map((u) => name(u)).filter((n): n is string => n !== null) : [];
    const host = data.host as { user?: unknown; viewers_count?: unknown } | undefined;
    const gift = data.gift as { name?: unknown; amount?: unknown } | undefined;
    return [
      {
        type,
        at,
        user: name(data.user) ?? name(host?.user) ?? name(data.sender),
        count:
          num((data.subscription as { total?: unknown } | undefined)?.total) ??
          num(host?.viewers_count) ??
          num(gift?.amount) ??
          (gifted.length || null),
        detail: text((data.reward as { reward_title?: unknown } | undefined)?.reward_title) ?? text(gift?.name),
        recipients: gifted,
      },
    ];
  });
}

/** A channel this account can open a dashboard for: its own and the ones it moderates. */
export interface ModeratedChannel {
  slug: string;
  username: string;
  avatarUrl: string | null;
  live: boolean;
}

const ModeratedSchema = z.object({
  data: z.object({
    channels: z
      .array(
        z.object({
          channel_slug: z.string().regex(/^[\w-]{1,40}$/),
          user_username: z.string().nullish(),
          profile_picture: z.string().nullish(),
          is_live: z.boolean().nullish(),
        }),
      )
      .nullish(),
  }),
});

/** Images are on Kick's own hosts; anything else is not shown. */
export function kickAvatar(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

/** GET /api/internal/v1/user/moderators: the channels this account can open a dashboard for (its own too), with avatar and live state. */
export async function getModeratedChannels(): Promise<ModeratedChannel[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: "/api/internal/v1/user/moderators", query: [], body: null, auth: "user" },
  });
  const parsed = ModeratedSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("The list of moderated channels had an unexpected shape"));
  return (parsed.data.data.channels ?? []).map((c) => ({
    slug: c.channel_slug.toLowerCase(),
    username: c.user_username || c.channel_slug,
    avatarUrl: kickAvatar(c.profile_picture),
    live: c.is_live ?? false,
  }));
}

const PersonSchema = z.union([
  z.object({ username: z.string().min(1) }).transform((p) => p.username),
  z.object({ user_username: z.string().min(1) }).transform((p) => p.user_username),
  z.object({ user: z.object({ username: z.string().min(1) }) }).transform((p) => p.user.username),
]);
const PeopleSchema = z.array(PersonSchema);
/** Kick wraps its lists in different ways, so each of them is read. */
const ModeratorsSchema = z.union([
  PeopleSchema,
  z.object({ data: PeopleSchema }).transform((a) => a.data),
  z.object({ moderators: PeopleSchema }).transform((a) => a.moderators),
  z.object({ data: z.object({ moderators: PeopleSchema }) }).transform((a) => a.data.moderators),
]);

/** The field names of an answer, three levels deep, with the first item of a list standing for all. */
function outline(value: unknown, depth = 3): string {
  if (Array.isArray(value)) return `[${value.length ? outline(value[0], depth) : ""}]`;
  if (typeof value !== "object" || value === null) return typeof value;
  return depth === 0
    ? "{…}"
    : `{${Object.entries(value)
        .map(([k, v]) => `${k}: ${outline(v, depth - 1)}`)
        .join(", ")}}`;
}

/** GET /api/internal/v1/channels/{slug}/community/moderators: their names. Kick tells them to those who run the channel. */
export async function getChannelModerators(slug: string): Promise<string[]> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "GET",
      path: `/api/internal/v1/channels/${slug}/community/moderators`,
      query: [],
      body: null,
      auth: "user",
    },
  });
  const parsed = ModeratorsSchema.safeParse(raw);
  if (!parsed.success) {
    // Only the names of the fields, nobody's data.
    console.warn("channel moderators: unexpected shape", outline(raw));
    throw new KickError("invalid_response", t("The list of moderators had an unexpected shape"));
  }
  return parsed.data;
}

/** What the dashboard's stream info shows. It is there while the channel is offline too. */
export interface StreamInfo {
  title: string;
  language: string | null;
  mature: boolean;
  category: { id: number; name: string; bannerUrl: string | null } | null;
  tags: string[];
}

const StreamInfoSchema = z.object({
  stream_title: z.string().nullish(),
  is_mature: z.boolean().nullish(),
  language: z.string().nullish(),
  category: z
    .object({ id: z.number(), name: z.string(), thumbnail: z.object({ src: z.string().nullish() }).nullish() })
    .nullish()
    .catch(null),
  tags: z.array(z.string()).nullish().catch(null),
});

/** GET /api/v2/channels/{slug}/stream-info. */
export async function getStreamInfo(slug: string): Promise<StreamInfo> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/stream-info`, query: [], body: null, auth: "user" },
  });
  const parsed = StreamInfoSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Stream info had an unexpected shape"));
  const s = parsed.data;
  return {
    title: s.stream_title ?? "",
    language: s.language ?? null,
    mature: s.is_mature ?? false,
    category: s.category ? { id: s.category.id, name: s.category.name, bannerUrl: kickAvatar(s.category.thumbnail?.src) } : null,
    tags: s.tags ?? [],
  };
}

/** Raids (hosts) another channel: Kick's `host` chat command, which only the broadcaster may use. */
export function raidChannel(slug: string, username: string): Promise<void> {
  return web("POST", `/api/v2/channels/${slug}/chat-commands`, { command: "host", parameter: username });
}

export interface PollDraft {
  title: string;
  options: string[];
  /** Seconds the poll is open. */
  durationSeconds: number;
  /** Seconds the result stays up after it closes. */
  resultSeconds: number;
}

export function createPoll(slug: string, draft: PollDraft): Promise<void> {
  const options = draft.options.map((o) => o.trim()).filter(Boolean);
  return web("POST", `/api/v2/channels/${slug}/polls`, {
    title: draft.title.trim(),
    options,
    duration: draft.durationSeconds,
    result_display_duration: draft.resultSeconds,
  });
}

export function endPoll(slug: string): Promise<void> {
  return web("DELETE", `/api/v2/channels/${slug}/polls`);
}

export interface PredictionDraft {
  title: string;
  outcomes: [string, string];
  /** Seconds viewers can bet. */
  durationSeconds: number;
}

export function createPrediction(slug: string, draft: PredictionDraft): Promise<void> {
  return web("POST", `/api/v2/channels/${slug}/predictions`, {
    title: draft.title.trim(),
    outcomes: [draft.outcomes[0].trim(), draft.outcomes[1].trim()],
    duration: draft.durationSeconds,
  });
}

export function lockPrediction(slug: string, id: string): Promise<void> {
  return web("PATCH", `/api/v2/channels/${slug}/predictions/${id}`, { state: "LOCKED" });
}

export function resolvePrediction(slug: string, id: string, winningOutcomeId: string): Promise<void> {
  const winning = /^\d+$/.test(winningOutcomeId) ? Number(winningOutcomeId) : winningOutcomeId;
  return web("PATCH", `/api/v2/channels/${slug}/predictions/${id}`, { state: "RESOLVED", winning_outcome_id: winning });
}

export function cancelPrediction(slug: string, id: string): Promise<void> {
  return web("PATCH", `/api/v2/channels/${slug}/predictions/${id}`, { state: "CANCELLED" });
}

/** A channel-points redemption waiting for a moderator to do it or to refuse it. */
export interface Redemption {
  id: string;
  user: string;
  /** The reward's title. */
  reward: string;
  /** What the viewer typed when redeeming, if the reward asks for it. */
  input: string | null;
  /** ms since epoch. */
  at: number;
}

/** GET /api/v2/channels/{slug}/redemptions: the pending redemptions, oldest first so the queue is worked in order. */
export async function listRedemptions(slug: string): Promise<Redemption[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/redemptions`, query: [], body: null, auth: "user" },
  });
  const list = (raw as { data?: { redemptions?: unknown } } | null)?.data?.redemptions;
  if (!Array.isArray(list)) return [];
  return list
    .flatMap((entry: unknown): Redemption[] => {
      const r = entry as {
        id?: unknown;
        username?: unknown;
        reward_title?: unknown;
        user_input?: unknown;
        status?: unknown;
        created_at?: unknown;
      };
      const id = text(r.id);
      const at = typeof r.created_at === "string" ? Date.parse(r.created_at) : NaN;
      if (!id || (r.status !== undefined && r.status !== "pending") || Number.isNaN(at)) return [];
      return [{ id, user: text(r.username) ?? "?", reward: text(r.reward_title) ?? "", input: text(r.user_input), at }];
    })
    .sort((a, b) => a.at - b.at);
}

/** POST …/redemptions/accept (done) or …/reject (refused: Kick gives the viewers their points back). Returns the ids Kick could not handle. */
export async function resolveRedemptions(slug: string, action: "accept" | "reject", ids: string[]): Promise<string[]> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "POST",
      path: `/api/v2/channels/${slug}/redemptions/${action}`,
      query: [],
      body: { redemption_ids: ids },
      auth: "user",
    },
  });
  const failed = (raw as { data?: { failed_redemption_ids?: unknown } } | null)?.data?.failed_redemption_ids;
  return Array.isArray(failed) ? failed.filter((id): id is string => typeof id === "string") : [];
}
