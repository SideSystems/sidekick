/**
 * UNDOCUMENTED: web.kick.com/api/v1/gamification — Kick's watch levels and
 * daily streaks. The level needs the kick.com website session.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { kickImage } from "./featured";
import { t } from "@/i18n";

export interface UserLevel {
  level: number;
  /** XP earned within the current level. */
  progressXp: number;
  /** XP still needed for the next level. */
  xpToNext: number;
  totalXp: number;
  badgeUrl: string | null;
  animatedBadgeUrl: string | null;
}

const LevelSchema = z.object({
  data: z.object({
    level: z.number(),
    progress_xp: z.number().nullish(),
    xp_to_next_level: z.number().nullish(),
    total_xp: z.number().nullish(),
    badge: z.object({ image_url: z.string().nullish(), animated_image_url: z.string().nullish() }).nullish(),
  }),
});

export async function getMyLevel(): Promise<UserLevel> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: "/api/v1/gamification/user/level", query: [], body: null, auth: "user" },
  });
  const parsed = LevelSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Level returned an unexpected shape"));
  const d = parsed.data.data;
  return {
    level: d.level,
    progressXp: d.progress_xp ?? 0,
    xpToNext: d.xp_to_next_level ?? 0,
    totalXp: d.total_xp ?? 0,
    badgeUrl: kickImage(d.badge?.image_url),
    animatedBadgeUrl: kickImage(d.badge?.animated_image_url),
  };
}

const StreakSchema = z.object({ data: z.object({ length_days: z.number() }) });

/** Consecutive days the user claimed Kick's daily reward. */
export async function getStreakDays(userId: number): Promise<number> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/gamification/users/${userId}/streak`, query: [], body: null, auth: "auto" },
  });
  const parsed = StreakSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Streak returned an unexpected shape"));
  return parsed.data.data.length_days;
}

export interface Challenge {
  id: string;
  name: string;
  recurrence: string;
  status: string;
  /** e.g. watch_time_minutes. */
  conditionType: string;
  progress: number;
  threshold: number;
  endsAt: string | null;
  /** What claiming it gave (a collectible), once claimed. */
  winner: RewardWinner | null;
  /** The odds per rarity, as fractions summing to 1. */
  odds: { rarity: string; chance: number }[];
  /** Claimed a card already owned: the watch time (minutes) Kick credited toward the level instead. Null otherwise. */
  consolationMinutes: number | null;
  /** A limited event box (GTA VI, Halloween, …) beside the daily one. */
  isEvent: boolean;
  /** Kick puts featured events first. */
  featured: boolean;
}

export interface RewardWinner {
  /** The collectible's id. */
  id: string;
  rarity: string;
  cardUrl: string | null;
  thumbnailUrl: string | null;
  /** Watch time toward the level won instead of a card (Weekly Reward, event boxes); its card is Kick's XP placeholder. */
  watchMinutes?: number | null;
}

const WinnerSchema = z.object({
  id: z.string(),
  rarity: z.string().nullish(),
  card_url: z.string().nullish(),
  thumbnail_url: z.string().nullish(),
  watch_time: z.object({ watch_time_minutes: z.number().nullish() }).nullish().catch(null),
});

function parseWinner(value: z.infer<typeof WinnerSchema> | null | undefined): RewardWinner | null {
  if (!value) return null;
  const watchMinutes = value.watch_time?.watch_time_minutes ?? null;
  return {
    id: value.id,
    rarity: value.rarity ?? "common",
    // An XP prize's card_url is a placeholder picture, not a collectible card.
    cardUrl: watchMinutes !== null ? null : kickImage(value.card_url),
    thumbnailUrl: kickImage(value.thumbnail_url),
    watchMinutes,
  };
}

const ChallengesSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string().nullish(),
      recurrence: z.string().nullish(),
      status: z.string().nullish(),
      condition: z.object({ type: z.string().nullish(), progress: z.number().nullish(), threshold: z.number().nullish() }).nullish(),
      window: z.object({ ends_at: z.string().nullish() }).nullish(),
      active_period: z.object({ starts_at: z.string().nullish(), ends_at: z.string().nullish() }).nullish().catch(null),
      featured: z.boolean().nullish().catch(null),
      contributes_to_streak: z.boolean().nullish().catch(null),
      winner: WinnerSchema.nullish().catch(null),
      drop_table: z
        .array(z.object({ rarity: z.string(), weighting: z.number() }))
        .nullish()
        .catch(null),
      // kick.com shows it as "+<duration> watch time to level" (its `levelProgress` kind "duplicate").
      consolation: z.object({ watch_time_minutes: z.number().nullish() }).nullish().catch(null),
    }),
  ),
});

/** The Daily Reward (keeps the streak) among the challenges; event boxes share its `recurrence: "daily"`. */
export const isDailyReward = (c: Challenge) => c.recurrence === "daily" && !c.isEvent;

/** Kick's challenges: the daily reward (see isDailyReward) and event boxes. */
export async function getChallenges(): Promise<Challenge[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: "/api/v1/gamification/challenges", query: [], body: null, auth: "user" },
  });
  const parsed = ChallengesSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Challenges returned an unexpected shape"));
  return parsed.data.data.map((c) => ({
    id: c.id,
    name: c.name ?? "Challenge",
    recurrence: c.recurrence ?? "",
    status: c.status ?? "",
    conditionType: c.condition?.type ?? "",
    progress: c.condition?.progress ?? 0,
    threshold: c.condition?.threshold ?? 0,
    endsAt: c.window?.ends_at ?? c.active_period?.ends_at ?? null,
    winner: parseWinner(c.winner),
    odds: oddsFrom(c.drop_table ?? []),
    consolationMinutes: c.consolation ? (c.consolation.watch_time_minutes ?? 0) : null,
    // Seen 2026-11-18: the GTA VI "Sunset Reward Case" is `recurrence: "daily"` with no `active_period` too; only
    // `contributes_to_streak: false` (and `featured`) set it apart from the Daily Reward.
    isEvent:
      c.contributes_to_streak === false ||
      (c.recurrence ?? "") !== "daily" ||
      Boolean(c.active_period?.starts_at || c.active_period?.ends_at),
    featured: c.featured ?? false,
  }));
}

const STATUS_ORDER: Record<string, number> = { claimable: 0, in_progress: 1, claimed: 2 };

/** kick.com's order: ready first, then in progress, then claimed; featured before the rest, the daily one last among equals. */
export function sortChallenges(list: Challenge[]): Challenge[] {
  const rank = (c: Challenge) => (isClaimable(c) ? 0 : (STATUS_ORDER[c.status] ?? 1));
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) || Number(b.featured) - Number(a.featured) || Number(a.recurrence === "daily") - Number(b.recurrence === "daily"),
  );
}

function oddsFrom(table: { rarity: string; weighting: number }[]): { rarity: string; chance: number }[] {
  const total = table.reduce((sum, row) => sum + Math.max(0, row.weighting), 0);
  return total > 0 ? table.map((row) => ({ rarity: row.rarity, chance: Math.max(0, row.weighting) / total })) : [];
}

/** Done but not collected yet. Kick's status names aren't documented, so progress decides too. */
export function isClaimable(challenge: Challenge): boolean {
  if (/claimed/i.test(challenge.status)) return false;
  return /complete|claimable|ready/i.test(challenge.status) || (challenge.threshold > 0 && challenge.progress >= challenge.threshold);
}

const ClaimBody = z.object({
  winner: WinnerSchema.nullish().catch(null),
  // kick.com spins its reel over exactly these cards. Seen empty for the GTA VI event box (2026-11-18): kick.com then opens it
  // without a reel (`reveal_type: "instant"`); the app spins over the prizes won from it instead.
  roulette: z.array(WinnerSchema.nullable().catch(null)).nullish().catch(null),
});
const ClaimSchema = ClaimBody.extend({ data: ClaimBody.nullish() });

export interface ClaimResult {
  winner: RewardWinner | null;
  /** The cards Kick's reel shows for this box; empty when the answer had none. */
  roulette: RewardWinner[];
}

/** Claims a challenge. The collectible won is null when the answer doesn't say (then read it from the challenge). */
export async function claimChallenge(id: string): Promise<ClaimResult> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "POST", path: `/api/v1/gamification/challenges/${id}/claim`, query: [], body: null, auth: "user" },
  });
  const parsed = ClaimSchema.safeParse(raw);
  if (!parsed.success) return { winner: null, roulette: [] };
  const body = parsed.data.data ?? parsed.data;
  return {
    winner: parseWinner(body.winner ?? parsed.data.winner),
    roulette: (body.roulette ?? []).flatMap((item) => parseWinner(item) ?? []),
  };
}

/** A prize won from an event box (kick.com/drops/rewards). */
export interface EventReward {
  id: string;
  /** The prize itself; a challenge's `winner.id` is this. */
  rewardId: string;
  /** "GTA Wheel". */
  name: string;
  /** The box it came from: "Sunset Reward Case", "Trick or Treat", … */
  event: string;
  rarity: string;
  /** badge, emote, kicks, redeemable_code, streak_recharge. */
  type: string;
  imageUrl: string | null;
}

const EventRewardsSchema = z.object({
  data: z.object({
    rewards: z.array(
      z.object({
        id: z.string(),
        reward_id: z.string().nullish(),
        display_label: z.string().nullish(),
        source_label: z.string().nullish(),
        rarity: z.string().nullish(),
        type: z.string().nullish(),
        thumbnail_url: z.string().nullish(),
      }),
    ),
  }),
});

/** The word on a prize card's tab, in English like the words on Kick's own cards ("EMOTE"). */
export function rewardKindLabel(type: string): string {
  const labels: Record<string, string> = {
    badge: "Badge",
    emote: "Emote",
    kicks: "KICKs",
    redeemable_code: "Code",
    streak_recharge: "Recharge",
  };
  return labels[type] ?? (type.replace(/_/g, " ") || "Reward");
}

/** Prizes won from event boxes. Kick keeps them apart from the collectibles (GET web.kick.com/api/v1/rewards). */
export async function getEventRewards(): Promise<EventReward[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: "/api/v1/rewards", query: [], body: null, auth: "user" },
  });
  const parsed = EventRewardsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Rewards returned an unexpected shape"));
  return parsed.data.data.rewards.map((r) => ({
    id: r.id,
    rewardId: r.reward_id ?? r.id,
    name: r.display_label ?? "",
    event: r.source_label ?? "",
    rarity: r.rarity ?? "common",
    type: r.type ?? "",
    imageUrl: kickImage(r.thumbnail_url),
  }));
}

export interface Collectible {
  id: string;
  type: string;
  rarity: string;
  owned: boolean;
  /** Full size (about 2356×3126, ~1 MB): only for the enlarged view. */
  cardUrl: string | null;
  /** 320 px wide via Kick's image resizer (~45 KB) for grids. */
  thumbUrl: string | null;
  /** From the card's file name ("Concerned_Common_card_…" → "Concerned"); empty when the file is named by id. */
  name: string;
}

const CollectiblesSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      type: z.string().nullish(),
      rarity: z.string().nullish(),
      owned: z.boolean().nullish(),
      card_url: z.string().nullish(),
    }),
  ),
});

/** Kick's CDN resizes on ?width= (Cloudflare image resizing). */
export function thumb(url: string | null): string | null {
  return url ? `${url}${url.includes("?") ? "&" : "?"}width=320` : null;
}

export function nameFromCard(url: string | null | undefined): string {
  const file = (url?.split(/[?#]/)[0]?.split("/").pop() ?? "").replace(/\.(?:png|webp|jpe?g|gif|avif)$/i, "");
  const name = file.split(/_(?:common|uncommon|rare|epic|legendary|mythic)_card/i)[0] ?? "";
  // Most cards are named by id only, and Kick's API has no name: the card art carries it.
  if (/^[0-9a-f]{8}-[0-9a-f-]+$/i.test(name)) return "";
  return name.replace(/_/g, " ").trim();
}

/** Every collectible (badges and emotes from daily rewards), marked owned or not. */
export async function getCollectibles(): Promise<Collectible[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: "/api/v1/gamification/collectibles", query: [], body: null, auth: "user" },
  });
  const parsed = CollectiblesSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Collectibles returned an unexpected shape"));
  return parsed.data.data.map((c) => ({
    id: c.id,
    type: c.type ?? "badge",
    rarity: c.rarity ?? "common",
    owned: c.owned ?? false,
    cardUrl: kickImage(c.card_url),
    thumbUrl: thumb(kickImage(c.card_url)),
    name: nameFromCard(c.card_url),
  }));
}
