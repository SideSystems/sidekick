import type { Emote } from "@/kick/emotes";
/**
 * App-level domain types. UI code depends only on these, never on raw Kick
 * payloads, so an adapter in `official/` or `unofficial/` can be swapped
 * without touching screens.
 */

export interface KickUser {
  id: number;
  name: string;
  avatarUrl: string | null;
}

export interface CategoryRef {
  id: number;
  name: string;
  /** Known from the website APIs; the official API only gives id and name. */
  slug?: string;
}

export interface Channel {
  userId: number;
  slug: string;
  title: string;
  description: string;
  category: CategoryRef | null;
  live: { viewers: number; startedAt: string | null; mature: boolean } | null;
  /** Everyone subscribed right now; a cancelled sub counts until it runs out. `null` when Kick doesn't say. */
  subscribers: number | null;
}

/** What a stream card needs; shared by followed live streams and discovery lists. */
export interface StreamCard {
  slug: string;
  username: string;
  avatarUrl: string | null;
  title: string;
  viewers: number;
  startedAt: string;
  thumbnailUrl: string | null;
  category: CategoryRef | null;
  mature: boolean;
}

/** A live stream of a known broadcaster (followed channels). */
export interface LiveStream extends StreamCard {
  userId: number;
  /** Absent on Kick streams. */
  platform?: "kick" | "twitch";
  /** What Twitch has the viewer confirm before it plays the stream ("Gambling"), in the app's language; absent when nothing. */
  contentWarnings?: string[];
}

// --- Chat --------------------------------------------------------------------

export type MessagePart = { type: "text"; text: string } | { type: "emote"; name: string; url: string };

export interface ChatBadge {
  name: string;
  imageUrl: string;
}

/** Kick's built-in roles (moderator, VIP, subscriber…), drawn from Kick's own icons. */
export interface RoleBadge {
  type: RoleBadgeType;
  /** Kick's label, e.g. "Moderator". */
  name: string;
  /** Months subscribed, or subs gifted. */
  count: number | null;
}

/** In the order Kick shows them. */
export const ROLE_BADGE_TYPES = [
  "trainwreckstv",
  "staff",
  "bot",
  "broadcaster",
  "moderator",
  "vip",
  "og",
  "subscriber",
  "founder",
  "sub_gifter",
  "sidekick",
  "verified",
] as const;
export type RoleBadgeType = (typeof ROLE_BADGE_TYPES)[number];

export interface ChatMessage {
  id: string;
  createdAt: number;
  /** `login`: on Twitch, where the shown name can be in another script. */
  sender: { id: number; username: string; login?: string; color: string | null; roles: RoleBadge[]; badges: ChatBadge[] };
  parts: MessagePart[];
  /** The message this one answers; `id` is null when Kick didn't send it. */
  replyTo: { id: string | null; username: string; text: string } | null;
  deleted: boolean;
  /** Our own message, shown before Kick has accepted it; replaced by the real one when it arrives. */
  pending?: boolean;
  /** A pending message that Kick has accepted: it is in chat for everyone and only our copy of it is still on its way, so it is not drawn dimmed. */
  accepted?: boolean;
  /** Set when this row is a channel-points redemption (parts = the viewer's input). */
  reward?: { title: string; color: string | null };
  /** Set when this row is a Kicks gift notice: who sent which gift, with their message (in `parts`). */
  kicks?: { giftId: string; name: string; amount: number; color: string | null; imageUrl: string | null; transactionId: string | null };
  /** Set when this row is a subscription notice: a new sub, a resub (months) or gifted subs. A sub's own message is in `parts`. */
  sub?: {
    kind: "new" | "resub" | "gift";
    months: number;
    /** Gifts: who got one in this event. */
    recipients: string[];
    /** Gifts: how many subs this gift holds, and how many the gifter has given in the channel in all. */
    count: number;
    total: number | null;
    /** Gifts: show the "gifted N to the community" card; Kick sets it on the first of a big gift's chunks only. */
    header: boolean;
  };
  /** Set when this row is a raid notice: the sender is the channel raiding in, `viewers` the audience they bring along. */
  raid?: { viewers: number };
  /** Set when this row is a notice that a 7TV emote of the channel was added, removed or renamed (`name` is the new name). */
  emoteChange?: { action: "added" | "removed" | "renamed"; name: string; oldName: string | null; emote: Emote; actor: string | null };
  /** Set when this row is a notice of a mod action; only moderators see it, and only the kinds they chose. */
  modAction?: ModAction;
  /** The message as Kick sent it: pinning hands it back to Kick unchanged. */
  source?: Record<string, unknown>;
}

/** A message a moderator (or the streamer) pinned above chat. */
export interface PinnedMessage {
  message: ChatMessage;
  pinnedBy: { username: string; color: string | null } | null;
}

/** A chat poll. Times are epoch ms; `hasVoted` is about the viewer (the website session). */
export interface ChatPoll {
  title: string;
  options: Array<{ id: number; label: string; votes: number }>;
  /** Voting ends here; the result then stays up until `resultsUntil`. */
  endsAt: number;
  resultsUntil: number;
  /** How long voting lasts in all (for a bar that runs down), when Kick says. */
  durationMs: number | null;
  hasVoted: boolean;
  votedOptionId: number | null;
}

export type PredictionState = "ACTIVE" | "LOCKED" | "RESOLVED" | "CANCELLED";

/** A channel-points prediction: two outcomes to bet on. Times are epoch ms. */
export interface ChatPrediction {
  id: string;
  title: string;
  state: PredictionState;
  /** Betting closes here (while ACTIVE). */
  endsAt: number | null;
  outcomes: Array<{
    id: string;
    title: string;
    /** Points bet on it. */ amount: number;
    /** Payout per point bet, once known. */ returnRate: number | null;
    /** The biggest bets on it (Kick sends its top 3); absent when the source didn't carry them. */
    topUsers?: Array<{ id: number; username: string; amount: number }>;
  }>;
  winningOutcomeId: string | null;
  /** The viewer's own bet. */
  userVote: { outcomeId: string; amount: number } | null;
  /** When we saw it end (resolved or cancelled), to show the result for a while. */
  settledAt: number | null;
}

/**
 * Something a moderator did, in the shape of Kick's mod log (`type` is its event type, e.g. `BannedUserAdded`).
 * Bans, timeouts and their lifting come live from the chatroom; the rest from the log.
 */
export interface ModAction {
  id: string;
  type: string;
  by: string | null;
  /** The chatter it was about, or the banned word, poll title or new stream title. */
  subject: string | null;
  /** A timeout's length. */
  minutes: number | null;
  /** A language code or a category name. */
  extra: string | null;
  /** The message it was about, when known (a pin: the pinned message). */
  message?: ChatMessage;
}

export type ChatEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "pinned"; pin: PinnedMessage }
  | { type: "unpinned" }
  | { type: "deleted"; messageId: string }
  | { type: "user_banned"; userId: number; action?: ModAction }
  | { type: "user_unbanned"; userId: number; action?: ModAction }
  | { type: "poll"; poll: ChatPoll | null }
  | { type: "prediction"; prediction: ChatPrediction; created: boolean }
  | { type: "cleared" };

export type ChatStatus = "connecting" | "connected" | "reconnecting" | "offline" | "error";

/** The channel a raid goes to, as Kick announces it. */
export interface RaidTarget {
  slug: string;
  username: string;
  avatar: string | null;
  category: string | null;
  viewers: number;
  thumbnail: string | null;
}

export interface ChatSourceHandlers {
  onEvent(event: ChatEvent): void;
  /** `retryAt` (epoch ms) accompanies `reconnecting`. */
  onStatus(status: ChatStatus, retryAt?: number): void;
  /** The channel's stream began or ended: what the page knows of it (live or not, viewers) is stale. */
  onLiveChange?(): void;
  /** The streamer raided (hosted) another channel: kick.com offers to follow the raid there. */
  onRaid?(target: RaidTarget): void;
  /** The round trip to the chat server in ms, measured about every ten seconds. */
  onPing?(ms: number): void;
  /** A streamer's goal was created, moved, reached or cancelled: the goal as Kick sends it (see kick/unofficial/goals). */
  onGoal?(goal: unknown): void;
  /** A chat mode was switched on or off: the chat rules the page knows are stale. */
  onRulesChange?(): void;
}

/** A live chat feed. Implementations own their connection and reconnect logic. */
export interface ChatSource {
  /** Drops the connection and opens a new one (on the other provider, where there is one): the feed went quiet while chat went on. */
  reconnect?(): void;
  dispose(): void;
}
