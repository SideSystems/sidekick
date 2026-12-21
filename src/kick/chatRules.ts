import { t, tn } from "@/i18n"; /** Who may post in a chatroom right now. Source-agnostic domain type. */
export interface ChatRules {
  /** Followers-only; `minFollowMinutes` is how long one must have followed (0 = any follower). */
  followersOnly: { minFollowMinutes: number } | null;
  subscribersOnly: boolean;
  emotesOnly: boolean;
  /** Minimum seconds between one user's messages, or null when slow mode is off. */
  slowModeSeconds: number | null;
}

export const OPEN_CHAT: ChatRules = { followersOnly: null, subscribersOnly: false, emotesOnly: false, slowModeSeconds: null };

export function hasRestrictions(rules: ChatRules): boolean {
  return rules.followersOnly !== null || rules.subscribersOnly || rules.emotesOnly || rules.slowModeSeconds !== null;
}

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

function plural(count: number, unit: string): string {
  return tn(count, `{count} ${unit}`, `{count} ${unit}s`);
}

/** 5760 → "4 days", 90 → "1 hour 30 minutes", 10 → "10 minutes". */
export function formatFollowDuration(minutes: number): string {
  if (minutes >= MINUTES_PER_DAY && minutes % MINUTES_PER_DAY === 0) return plural(minutes / MINUTES_PER_DAY, "day");
  if (minutes >= MINUTES_PER_HOUR) {
    const hours = Math.floor(minutes / MINUTES_PER_HOUR);
    const rest = minutes % MINUTES_PER_HOUR;
    return rest === 0 ? plural(hours, "hour") : `${plural(hours, "hour")} ${plural(rest, "minute")}`;
  }
  return plural(minutes, "minute");
}

/**
 * Whether the followers-only rule lets this user chat. `followedAt` is only
 * known for follows made in this app (Kick doesn't report follow dates);
 * without it, an existing follow is assumed to be old enough.
 */
export type FollowGate = { kind: "open" } | { kind: "must_follow" } | { kind: "wait"; until: number };

export function followGate(rules: ChatRules, follow: { following: boolean; followedAt: number | undefined }, now: number): FollowGate {
  if (!rules.followersOnly) return { kind: "open" };
  if (!follow.following) return { kind: "must_follow" };
  const until = follow.followedAt === undefined ? 0 : follow.followedAt + rules.followersOnly.minFollowMinutes * 60_000;
  return until > now ? { kind: "wait", until } : { kind: "open" };
}

export function followersLabel(rules: ChatRules): string | null {
  if (!rules.followersOnly) return null;
  const min = rules.followersOnly.minFollowMinutes;
  return min > 0 ? t("Followers ({v1}+)", { v1: formatFollowDuration(min) }) : t("Followers only");
}

/** Labels for the rules other than followers-only (that one depends on the user's follow). */
export function describeRules(rules: ChatRules): string[] {
  const labels: string[] = [];
  if (rules.subscribersOnly) labels.push(t("Subscribers only"));
  if (rules.emotesOnly) labels.push(t("Emotes only"));
  if (rules.slowModeSeconds !== null) labels.push(t("Slow mode {slowModeSeconds}s", { slowModeSeconds: rules.slowModeSeconds }));
  return labels;
}

/** Explains why Kick refused a message (HTTP 403), most specific rule first. */
export function explainRefusal(rules: ChatRules, moderator = false): string {
  // Moderators are exempt from the followers, subscribers and emotes rules, so those can't be the reason.
  if (moderator) return t("Kick refused the message although you moderate this chat. Try again in a moment.");
  if (rules.subscribersOnly) return t("Only subscribers can chat here.");
  if (rules.followersOnly) {
    const min = rules.followersOnly.minFollowMinutes;
    return min > 0
      ? t("This chat is for followers who have followed for at least {v1}.", { v1: formatFollowDuration(min) })
      : t("This chat is for followers. Follow the channel on kick.com, then try again.");
  }
  if (rules.emotesOnly) return t("Only emotes are allowed right now.");
  return t("Kick refused the message. You may be timed out or banned in this chat.");
}
