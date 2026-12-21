/**
 * REVERSE-ENGINEERED: payloads of Kick's website chat socket. Everything here
 * is untrusted input — validated, size-limited and reduced to plain data. The
 * UI renders it as text nodes and `<img>` only (never HTML).
 */
import { kicksGiftAsset } from "@/kick/kicksAssets";
import { z } from "zod";
import { logInfo } from "@/lib/logger";
import { parsePoll } from "./poll";
import { parsePrediction } from "./prediction";
import {
  ROLE_BADGE_TYPES,
  type ChatBadge,
  type ChatEvent,
  type ChatMessage,
  type MessagePart,
  type ModAction,
  type PinnedMessage,
  type RaidTarget,
  type RoleBadge,
  type RoleBadgeType,
} from "@/kick/types";

const EMOTE_TOKEN = /\[emote:(\d{1,12}):([^\]\s]{1,64})\]/g;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const MAX_CONTENT_LENGTH = 2_000;
const MAX_BADGES = 6;

export function emoteUrl(id: string): string {
  return `https://files.kick.com/emotes/${id}/fullsize`;
}

/** Only images served by Kick's own hosts are rendered. */
function safeKickImageUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname;
    return url.protocol === "https:" && (host === "kick.com" || host.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

export function parseContent(content: string): MessagePart[] {
  const text = content.slice(0, MAX_CONTENT_LENGTH);
  const parts: MessagePart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(EMOTE_TOKEN)) {
    const [token, id, name] = match;
    if (id === undefined || name === undefined) continue;
    if (match.index > cursor) parts.push({ type: "text", text: text.slice(cursor, match.index) });
    parts.push({ type: "emote", name, url: emoteUrl(id) });
    cursor = match.index + token.length;
  }
  if (cursor < text.length) parts.push({ type: "text", text: text.slice(cursor) });
  return parts;
}

/** Plain-text rendering of a message, e.g. for reply previews. */
export function partsToText(parts: readonly MessagePart[]): string {
  return parts.map((part) => (part.type === "text" ? part.text : part.name)).join("");
}

/** `selected`: whether the chatter shows this badge in chat; Kick lists the ones they have but keep hidden (the level, say) too. */
const BadgeSchema = z.object({ name: z.string(), image_url: z.string().nullish(), selected: z.boolean().nullish() });
const RoleSchema = z.object({ type: z.string(), text: z.string().max(60).nullish(), count: z.number().nullish() });

const SenderSchema = z.object({
  id: z.number(),
  username: z.string(),
  identity: z
    .object({ color: z.string().nullish(), badges: z.array(RoleSchema).nullish().catch(null), badges_v2: z.array(BadgeSchema).nullish() })
    .nullish(),
});

const MetadataSchema = z
  .object({
    original_sender: z.object({ username: z.string() }).nullish(),
    original_message: z.object({ id: z.string().max(64).nullish(), content: z.string() }).nullish(),
    /** A subscription anniversary: the message is a "celebration" and carries the months. */
    celebration: z.object({ type: z.string().nullish(), total_months: z.number().nullish() }).nullish(),
  })
  .nullish();

const ChatMessageSchema = z.object({
  id: z.string(),
  type: z.string().nullish(),
  content: z.string(),
  created_at: z.string().nullish(),
  sender: SenderSchema,
  metadata: MetadataSchema,
});

/** The history API sends metadata as a JSON string ("null" when empty). */
function decodeMetadata(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const HistorySchema = z.object({ data: z.object({ messages: z.array(z.unknown()) }) });

const PinnedSchema = z.object({ message: z.unknown(), pinned_by: SenderSchema.nullish() });

/**
 * A pinned message, as the history API (`data.pinned_message`) and the
 * PinnedMessageCreatedEvent send it. `null` when malformed.
 */
export function parsePinned(raw: unknown): PinnedMessage | null {
  const pinned = PinnedSchema.safeParse(raw);
  if (!pinned.success || typeof pinned.data.message !== "object" || pinned.data.message === null) return null;
  const item = pinned.data.message as { metadata?: unknown };
  const message = ChatMessageSchema.safeParse({ ...item, metadata: decodeMetadata(item.metadata) });
  if (!message.success) return null;
  const by = pinned.data.pinned_by;
  const color = by?.identity?.color;
  return {
    message: toChatMessage(message.data),
    pinnedBy: by ? { username: by.username, color: color && HEX_COLOR.test(color) ? color : null } : null,
  };
}

/** The history API's pinned message: `null` when none is pinned, `undefined` when the field is missing. */
export function parseHistoryPinned(raw: unknown): PinnedMessage | null | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const data = (raw as { data?: { pinned_message?: unknown } }).data;
  if (!data || !("pinned_message" in data)) return undefined;
  return data.pinned_message == null ? null : parsePinned(data.pinned_message);
}
const MAX_HISTORY = 100;

/**
 * Recent messages from web.kick.com/api/v1/chat/{channel id}/history (newest
 * first), oldest first like the socket. Malformed entries are skipped. The order is the API's, turned round, not sorted by
 * `created_at`: a bot's reply can carry an earlier time than the command it answers, and the website shows them as Kick sent them.
 */
export function parseChatHistory(raw: unknown): ChatMessage[] {
  const parsed = HistorySchema.safeParse(raw);
  if (!parsed.success) return [];
  return parsed.data.data.messages
    .slice(0, MAX_HISTORY)
    .flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const decoded = { ...item, metadata: decodeMetadata((item as { metadata?: unknown }).metadata) };
      const message = ChatMessageSchema.safeParse(decoded);
      return message.success ? [toChatMessage(message.data, decoded)] : [];
    })
    .reverse();
}

const MessageDeletedSchema = z.object({ message: z.object({ id: z.string() }) });

const RewardRedeemedSchema = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  reward_title: z.string(),
  username: z.string(),
  user_id: z.number().nullish(),
  user_input: z.string().nullish(),
  reward_background_color: z.string().nullish(),
});

/** A channel-points redemption, shown in chat as its own row. */
function toRewardMessage(raw: z.infer<typeof RewardRedeemedSchema>): ChatMessage {
  const color = raw.reward_background_color;
  return {
    id: `reward:${raw.id ?? `${raw.username}:${Date.now()}`}`,
    createdAt: Date.now(),
    sender: { id: raw.user_id ?? 0, username: raw.username, color: null, roles: [], badges: [] },
    parts: raw.user_input ? parseContent(raw.user_input) : [],
    replyTo: null,
    deleted: false,
    reward: { title: raw.reward_title, color: color && HEX_COLOR.test(color) ? color : null },
  };
}

const SubscriptionSchema = z.object({
  username: z.string().min(1).max(60),
  months: z.number().nullish(),
  custom_message: z.string().nullish(),
});

const GiftedSubsSchema = z.object({
  gifter_username: z.string().min(1).max(60),
  gifted_usernames: z.array(z.string().max(60)).max(500).nullish(),
  gifted_total: z.number().nullish(),
  gifter_total: z.number().nullish(),
  ui_metadata: z.object({ showHeaderMessage: z.boolean().nullish() }).nullish(),
  /** A big gift arrives in chunks; only the first carries the card. */
  chunk_details: z.object({ chunk_index: z.number().nullish(), total_chunks: z.number().nullish() }).nullish(),
});

type SubInfo = NonNullable<ChatMessage["sub"]>;

function subInfo(kind: SubInfo["kind"], rest: Partial<SubInfo> = {}): SubInfo {
  return { kind, months: 1, recipients: [], count: 0, total: null, header: false, ...rest };
}

function toSubMessage(username: string, sub: SubInfo, message = ""): ChatMessage {
  return {
    id: `sub:${username}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    sender: { id: 0, username, color: null, roles: [], badges: [] },
    parts: message ? parseContent(message) : [],
    replyTo: null,
    deleted: false,
    sub,
  };
}
const KicksGiftedSchema = z.object({
  message: z.string().nullish(),
  sender: z.object({ id: z.number().nullish(), username: z.string(), username_color: z.string().nullish() }),
  gift: z.object({ gift_id: z.string(), name: z.string(), amount: z.number() }),
  gift_transaction_id: z.string().nullish(),
});
const RaidSchema = z.object({
  user: z.object({ id: z.number().nullish(), username: z.string().min(1).max(60) }),
  message: z.object({ numberOfViewers: z.number().int().min(0) }),
});
/** The streamer raiding out (`ChatMoveToSupportedChannelEvent` on `channel.<id>`): `hosted` is where the viewers go. */
const RaidOutSchema = z.object({
  hosted: z.object({
    slug: z.string().regex(/^[\w-]{1,60}$/),
    username: z.string().min(1).max(60),
    profile_pic: z.string().nullish().catch(null),
    category: z.string().nullish().catch(null),
    viewers_count: z.number().nullish().catch(null),
    preview_thumbnail: z.object({ src: z.string() }).nullish().catch(null),
  }),
});

export function toRaidTarget(data: unknown): RaidTarget | null {
  const parsed = RaidOutSchema.safeParse(data);
  if (!parsed.success) return null;
  const h = parsed.data.hosted;
  return {
    slug: h.slug,
    username: h.username,
    avatar: h.profile_pic || null,
    category: h.category || null,
    viewers: h.viewers_count ?? 0,
    thumbnail: h.preview_thumbnail?.src || null,
  };
}
const KicksGiftDeletedSchema = z.object({ gifted_transaction_id: z.string() });

/** The id a Kicks gift row has, so that its deletion can find it. */
export const kicksRowId = (transactionId: string) => `kicks:${transactionId}`;

const ModUserSchema = z
  .object({ username: z.string().min(1).max(60) })
  .nullish()
  .catch(null);
const UserBannedSchema = z.object({
  id: z.union([z.string(), z.number()]).nullish().catch(null),
  user: z.object({ id: z.number(), username: z.string().min(1).max(60).nullish().catch(null) }),
  banned_by: ModUserSchema,
  unbanned_by: ModUserSchema,
  permanent: z.boolean().nullish().catch(null),
  duration: z.number().nullish().catch(null),
});

let modActionCounter = 0;

/** The notice row's details of a ban or an unban; none when Kick left out whom it was about. */
function toModAction(data: z.infer<typeof UserBannedSchema>, banned: boolean): ModAction | undefined {
  const username = data.user.username;
  if (!username) return undefined;
  // A timeout is a ban that isn't permanent; lifting one early is an untimeout.
  const timeout = data.permanent === false;
  return {
    id: `mod:${data.id ?? `${Date.now()}:${++modActionCounter}`}`,
    // The mod log's names for these; lifting a timeout has none there.
    type: banned ? (timeout ? "UserTimeouted" : "BannedUserAdded") : timeout ? "UserTimeoutLifted" : "BannedUserDeleted",
    subject: username,
    by: (banned ? data.banned_by : data.unbanned_by)?.username ?? null,
    minutes: banned && timeout && data.duration ? data.duration : null,
    extra: null,
  };
}

function toBadges(raw: z.infer<typeof BadgeSchema>[] | null | undefined): ChatBadge[] {
  const badges: ChatBadge[] = [];
  for (const badge of raw ?? []) {
    if (badge.selected === false) continue;
    const imageUrl = badge.image_url ? safeKickImageUrl(badge.image_url) : null;
    if (imageUrl) badges.push({ name: badge.name, imageUrl });
    if (badges.length === MAX_BADGES) break;
  }
  return badges;
}

function toRoles(raw: z.infer<typeof RoleSchema>[] | null | undefined): RoleBadge[] {
  const known = (type: string): type is RoleBadgeType => (ROLE_BADGE_TYPES as readonly string[]).includes(type);
  return (raw ?? [])
    .flatMap((b) => (known(b.type) ? [{ type: b.type, name: b.text?.trim() || b.type, count: b.count ?? null }] : []))
    .sort((a, b) => ROLE_BADGE_TYPES.indexOf(a.type) - ROLE_BADGE_TYPES.indexOf(b.type))
    .slice(0, MAX_BADGES);
}

function toChatMessage(raw: z.infer<typeof ChatMessageSchema>, source?: unknown): ChatMessage {
  const color = raw.sender.identity?.color;
  const created = raw.created_at ? Date.parse(raw.created_at) : NaN;
  const original = raw.metadata;
  const celebration =
    raw.type === "celebration" && raw.metadata?.celebration?.type === "subscription_renewed" ? raw.metadata.celebration : null;
  return {
    ...(typeof source === "object" && source !== null && !Array.isArray(source) ? { source: source as Record<string, unknown> } : {}),
    id: raw.id,
    createdAt: Number.isNaN(created) ? Date.now() : created,
    sender: {
      id: raw.sender.id,
      username: raw.sender.username,
      color: color && HEX_COLOR.test(color) ? color : null,
      roles: toRoles(raw.sender.identity?.badges),
      badges: toBadges(raw.sender.identity?.badges_v2),
    },
    parts: parseContent(raw.content),
    replyTo:
      original?.original_sender && original.original_message
        ? {
            id: original.original_message.id ?? null,
            username: original.original_sender.username,
            text: partsToText(parseContent(original.original_message.content)).slice(0, 200),
          }
        : null,
    deleted: false,
    // Kick shows a resub or anniversary as a notice, with the subscriber's own message under it.
    ...(celebration ? { sub: subInfo("resub", { months: Math.max(1, Math.floor(celebration.total_months ?? 1)) }) } : {}),
  };
}

/**
 * Maps a socket event to a chat event. Unknown events and malformed payloads
 * return `null` — a format change degrades chat, it doesn't crash it.
 */
export function toChatEvent(eventName: string, data: unknown): ChatEvent | null {
  switch (eventName) {
    case "App\\Events\\ChatMessageEvent": {
      const parsed = ChatMessageSchema.safeParse(data);
      return parsed.success ? { type: "message", message: toChatMessage(parsed.data, data) } : null;
    }
    case "App\\Events\\MessageDeletedEvent": {
      const parsed = MessageDeletedSchema.safeParse(data);
      return parsed.success ? { type: "deleted", messageId: parsed.data.message.id } : null;
    }
    case "App\\Events\\UserBannedEvent": {
      const parsed = UserBannedSchema.safeParse(data);
      return parsed.success ? { type: "user_banned", userId: parsed.data.user.id, action: toModAction(parsed.data, true) } : null;
    }
    case "App\\Events\\PollUpdateEvent": {
      const poll = parsePoll(typeof data === "object" && data !== null && "poll" in data ? data.poll : null);
      return poll ? { type: "poll", poll } : null;
    }
    // Kicks gifts arrive on the channel's own channel, named without the namespace.
    case "KicksGifted": {
      const parsed = KicksGiftedSchema.safeParse(data);
      // The shape of what Kick sends (field names only), for the diagnostics report.
      logInfo("kicks gift event", eventName, {
        keys: data && typeof data === "object" ? Object.keys(data) : null,
        readable: parsed.success,
      });
      if (!parsed.success) return null;
      const { sender, gift, message, gift_transaction_id: transactionId } = parsed.data;
      const asset = kicksGiftAsset(gift.gift_id);
      const color = sender.username_color && HEX_COLOR.test(sender.username_color) ? sender.username_color : null;
      return {
        type: "message",
        message: {
          id: transactionId
            ? kicksRowId(transactionId)
            : `kicks:${sender.username}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
          sender: { id: sender.id ?? 0, username: sender.username, color, roles: [], badges: [] },
          parts: message ? parseContent(message) : [],
          replyTo: null,
          deleted: false,
          kicks: {
            giftId: gift.gift_id,
            name: gift.name,
            amount: gift.amount,
            color: asset?.color ?? null,
            imageUrl: asset?.staticUrl ?? null,
            transactionId: transactionId ?? null,
          },
        },
      };
    }
    // Another channel raiding in; Kick names it "hosted" and sends it on the chatroom's own, unversioned channel.
    case "App\\Events\\StreamHostedEvent": {
      const parsed = RaidSchema.safeParse(data);
      if (!parsed.success) return null;
      const { user, message } = parsed.data;
      return {
        type: "message",
        message: {
          id: `raid:${user.username}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
          sender: { id: user.id ?? 0, username: user.username, color: null, roles: [], badges: [] },
          parts: [],
          replyTo: null,
          deleted: false,
          raid: { viewers: message.numberOfViewers },
        },
      };
    }
    case "KicksGiftedDeleted": {
      const parsed = KicksGiftDeletedSchema.safeParse(data);
      return parsed.success ? { type: "deleted", messageId: kicksRowId(parsed.data.gifted_transaction_id) } : null;
    }
    case "PredictionCreated":
    case "PredictionUpdated": {
      const prediction = parsePrediction(typeof data === "object" && data !== null && "prediction" in data ? data.prediction : null);
      return prediction ? { type: "prediction", prediction, created: eventName === "PredictionCreated" } : null;
    }
    case "App\\Events\\PollDeleteEvent":
      return { type: "poll", poll: null };
    case "App\\Events\\UserUnbannedEvent": {
      const parsed = UserBannedSchema.safeParse(data);
      return parsed.success ? { type: "user_unbanned", userId: parsed.data.user.id, action: toModAction(parsed.data, false) } : null;
    }
    case "App\\Events\\ChatroomClearEvent":
      return { type: "cleared" };
    case "App\\Events\\PinnedMessageCreatedEvent": {
      const pin = parsePinned(data);
      return pin ? { type: "pinned", pin } : null;
    }
    case "App\\Events\\PinnedMessageDeletedEvent":
      return { type: "unpinned" };
    case "RewardRedeemedEvent":
    case "App\\Events\\RewardRedeemedEvent": {
      const parsed = RewardRedeemedSchema.safeParse(data);
      return parsed.success ? { type: "message", message: toRewardMessage(parsed.data) } : null;
    }
    case "App\\Events\\SubscriptionEvent": {
      const parsed = SubscriptionSchema.safeParse(data);
      if (!parsed.success) return null;
      // A resub arrives as a "celebration" chat message (with the subscriber's message), and kick.com skips this event then too.
      if ((parsed.data.months ?? 1) > 1) return null;
      return { type: "message", message: toSubMessage(parsed.data.username, subInfo("new"), parsed.data.custom_message ?? "") };
    }
    // On the rewards channel Kick names it without the namespace.
    case "GiftedSubscriptionsEvent":
    case "App\\Events\\GiftedSubscriptionsEvent": {
      const parsed = GiftedSubsSchema.safeParse(data);
      if (!parsed.success) return null;
      const recipients = parsed.data.gifted_usernames ?? [];
      const count = Math.max(0, Math.floor(parsed.data.gifted_total ?? recipients.length));
      // The card is Kick's to ask for (`showHeaderMessage`); when it doesn't say, a gift or its first chunk gets one.
      const asked = parsed.data.ui_metadata?.showHeaderMessage;
      const firstChunk = (parsed.data.chunk_details?.chunk_index ?? 0) === 0;
      const header = asked ?? firstChunk;
      // The shape of what Kick sends (counts and flags, no names), for the diagnostics report.
      logInfo("sub gift event", eventName, {
        keys: Object.keys(data as object),
        recipients: recipients.length,
        gifted_total: parsed.data.gifted_total ?? null,
        gifter_total: parsed.data.gifter_total ?? null,
        ui_metadata: parsed.data.ui_metadata ?? null,
        chunk_details: parsed.data.chunk_details ?? null,
        header,
      });
      const info = subInfo("gift", { recipients, count, total: parsed.data.gifter_total ?? null, header });
      return { type: "message", message: toSubMessage(parsed.data.gifter_username, info) };
    }
    default:
      return null;
  }
}
