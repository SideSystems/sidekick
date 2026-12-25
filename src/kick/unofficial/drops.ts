/**
 * UNDOCUMENTED: web.kick.com/api/v1/drops — Kick Drops. Campaigns are public;
 * progress (the inventory) and claiming need the kick.com website session.
 * Progress is counted in watched minutes.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { logInfo } from "@/lib/logger";
import { kickImage } from "./featured";
import { t } from "@/i18n";

const ASSET_BASE = "https://ext.kick.com/";

export interface DropReward {
  id: string;
  name: string;
  imageUrl: string | null;
  requiredMinutes: number;
  /** Watched minutes counted toward this reward (clamped to `requiredMinutes` when known). */
  watchedMinutes: number;
  /** 0–1; populated from progress results (or derived from `progress_units / required_units`). */
  progress: number;
  claimed: boolean;
}

export interface DropChannel {
  slug: string;
  username: string;
  avatarUrl: string | null;
}

export interface DropCampaign {
  id: string;
  name: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  category: { id: number; name: string; slug: string; imageUrl: string | null } | null;
  organization: { name: string; logoUrl: string | null } | null;
  /** Empty = any channel streaming the category counts. */
  channels: DropChannel[];
  rewards: DropReward[];
  /** Minutes watched so far (progress results only). */
  watchedMinutes: number;
  url: string | null;
  /** The game account to link before rewards can be delivered (some campaigns). */
  connectUrl: string | null;
}

function assetUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.startsWith("https://") ? kickImage(value) : kickImage(ASSET_BASE + value.replace(/^\/+/, ""));
}

export function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

const IdSchema = z.union([z.string(), z.number()]).transform(String);
const NumSchema = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  });

const RewardSchema = z.object({
  id: IdSchema,
  name: z.string().nullish(),
  image_url: z.string().nullish(),
  required_units: NumSchema,
  progress: NumSchema,
  progress_units: NumSchema,
  claimed: z.boolean().nullish(),
  claimed_at: z.string().nullish(),
  status: z.string().nullish(),
});

const CampaignSchema = z.object({
  id: IdSchema,
  name: z.string().nullish(),
  status: z.string().nullish(),
  starts_at: z.string().nullish(),
  ends_at: z.string().nullish(),
  url: z.string().nullish(),
  connect_url: z.string().nullish(),
  progress_units: NumSchema,
  category: z
    .object({
      id: NumSchema,
      name: z.string().nullish(),
      slug: z.string().nullish(),
      image_url: z.string().nullish(),
    })
    .nullish(),
  organization: z.object({ name: z.string().nullish(), logo_url: z.string().nullish() }).nullish(),
  channels: z
    .array(
      z.object({
        slug: z.string().nullish(),
        user: z.object({ username: z.string().nullish(), profile_picture: z.string().nullish() }).nullish(),
      }),
    )
    .nullish(),
  rewards: z.array(RewardSchema).nullish(),
});

const ListSchema = z.union([z.object({ data: z.array(CampaignSchema).nullish() }).transform((v) => v.data ?? []), z.array(CampaignSchema)]);

function normalizeProgressRatio(value: number): number {
  // Kick has returned both 0..1 ratios (0.45) and 0..100 percentages (45) depending on endpoint/version.
  const ratio = value > 1 ? value / 100 : value;
  return Math.min(1, Math.max(0, ratio));
}

function toReward(r: z.infer<typeof RewardSchema>, campaignUnits: number | null): DropReward {
  const requiredMinutes = Math.max(0, r.required_units ?? 0);
  const claimed = Boolean(r.claimed) || r.status?.toLowerCase() === "claimed" || Boolean(r.claimed_at);
  const units = r.progress_units ?? campaignUnits ?? null;

  let progress = 0;
  if (claimed) {
    progress = 1;
  } else if (r.progress !== null && r.progress > 0) {
    progress = normalizeProgressRatio(r.progress);
  } else if (requiredMinutes > 0 && units !== null && units > 0) {
    progress = Math.min(1, Math.max(0, units / requiredMinutes));
  }

  let watchedMinutes = 0;
  if (claimed && requiredMinutes > 0) {
    watchedMinutes = requiredMinutes;
  } else if (units !== null && units > 0) {
    watchedMinutes = requiredMinutes > 0 ? Math.min(requiredMinutes, Math.floor(units)) : Math.floor(units);
  } else if (progress > 0 && requiredMinutes > 0) {
    watchedMinutes = Math.min(requiredMinutes, Math.floor(progress * requiredMinutes));
  }

  return {
    id: r.id,
    name: r.name ?? "Reward",
    imageUrl: assetUrl(r.image_url),
    requiredMinutes,
    watchedMinutes,
    progress,
    claimed,
  };
}

function toCampaign(raw: z.infer<typeof CampaignSchema>): DropCampaign {
  const campaignUnits = raw.progress_units;
  const rewards = (raw.rewards ?? []).map((r) => toReward(r, campaignUnits));
  const derivedWatched = rewards.reduce((max, r) => Math.max(max, r.watchedMinutes), 0);
  return {
    id: raw.id,
    name: raw.name ?? "Campaign",
    status: raw.status ?? "",
    startsAt: raw.starts_at ?? null,
    endsAt: raw.ends_at ?? null,
    category:
      raw.category && raw.category.name && raw.category.slug
        ? {
            id: raw.category.id ?? 0,
            name: raw.category.name,
            slug: raw.category.slug,
            imageUrl: kickImage(raw.category.image_url),
          }
        : null,
    organization: raw.organization?.name ? { name: raw.organization.name, logoUrl: assetUrl(raw.organization.logo_url) } : null,
    channels: (raw.channels ?? [])
      .filter((c): c is typeof c & { slug: string } => Boolean(c.slug))
      .map((c) => ({
        slug: c.slug,
        username: c.user?.username || c.slug,
        avatarUrl: kickImage(c.user?.profile_picture),
      })),
    rewards,
    watchedMinutes: campaignUnits !== null && campaignUnits > 0 ? Math.floor(campaignUnits) : derivedWatched,
    url: safeUrl(raw.url),
    connectUrl: safeUrl(raw.connect_url),
  };
}

/** Parses a Kick `/api/v1/drops/campaigns` or `/api/v1/drops/progress` payload into normalized campaigns. */
export function parseDropCampaigns(raw: unknown): DropCampaign[] {
  const parsed = ListSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    logInfo(`drops: unexpected payload shape at ${issue?.path.join(".") || "root"}: ${issue?.message ?? "invalid"}`);
    throw new KickError("invalid_response", t("Drops returned an unexpected shape"));
  }
  return parsed.data.map(toCampaign);
}

/**
 * Merges per-user `/api/v1/drops/progress` entries into the public `/api/v1/drops/campaigns` list so active campaigns
 * show live progress bars and Claim buttons while keeping full campaign metadata (channels, category, connect link).
 */
export function mergeCampaignProgress<C extends DropCampaign>(
  campaigns: readonly C[],
  progressList: readonly DropCampaign[] | undefined,
): C[] {
  if (!progressList || progressList.length === 0) return [...campaigns];
  const byId = new Map(progressList.map((c) => [c.id, c]));
  return campaigns.map((campaign) => {
    const prog = byId.get(campaign.id);
    if (!prog) return campaign;
    const rewardProgress = new Map(prog.rewards.map((r) => [r.id, r]));
    const watchedCampaign = Math.max(campaign.watchedMinutes, prog.watchedMinutes);
    return {
      ...campaign,
      watchedMinutes: watchedCampaign,
      rewards: campaign.rewards.map((reward) => {
        const matched = rewardProgress.get(reward.id);
        if (matched) {
          return {
            ...reward,
            progress: Math.max(reward.progress, matched.progress),
            watchedMinutes: Math.max(reward.watchedMinutes, matched.watchedMinutes),
            claimed: reward.claimed || matched.claimed,
          };
        }
        if (watchedCampaign > 0 && reward.requiredMinutes > 0) {
          return {
            ...reward,
            watchedMinutes: Math.min(reward.requiredMinutes, watchedCampaign),
            progress: Math.min(1, watchedCampaign / reward.requiredMinutes),
          };
        }
        return reward;
      }),
    };
  });
}

async function list(path: string, auth: "auto" | "user"): Promise<DropCampaign[]> {
  const raw = await call<unknown>("kick_request", { request: { api: "webapp", method: "GET", path, query: [], body: null, auth } });
  return parseDropCampaigns(raw);
}

/** Every campaign Kick lists, active and expired. */
export function getDropCampaigns(): Promise<DropCampaign[]> {
  return list("/api/v1/drops/campaigns", "auto");
}

/** Campaigns the user has progress in, with per-reward progress and claim state. */
export function getDropProgress(): Promise<DropCampaign[]> {
  return list("/api/v1/drops/progress", "user");
}

export async function claimDrop(rewardId: string, campaignId: string): Promise<void> {
  await call("kick_request", {
    request: {
      api: "webapp",
      method: "POST",
      path: "/api/v1/drops/claim",
      query: [],
      body: { reward_id: rewardId, campaign_id: campaignId },
      auth: "user",
    },
  });
}

export const isActiveCampaign = (c: DropCampaign, now = Date.now()) => c.status === "active" && (!c.endsAt || Date.parse(c.endsAt) > now);
