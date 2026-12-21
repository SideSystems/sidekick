/**
 * UNDOCUMENTED: Kick channel points — kick.com/api/v2/channels/{slug}/points
 * (your balance, website session), …/rewards (what's on offer, public) and
 * POST …/rewards/{id}/redeem.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { ulid } from "@/lib/ulid";
import { t } from "@/i18n";

export interface ChannelReward {
  id: string;
  title: string;
  description: string;
  cost: number;
  color: string | null;
  /** Out of stock / paused by the streamer: listed but can't be redeemed. */
  paused: boolean;
  needsInput: boolean;
  prompt: string;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const PointsSchema = z.object({ data: z.object({ points: z.number() }) });

export async function getChannelPoints(slug: string): Promise<number> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/points`, query: [], body: null, auth: "user" },
  });
  const parsed = PointsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Points returned an unexpected shape"));
  return parsed.data.data.points;
}

const RewardsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string().nullish(),
      cost: z.number(),
      background_color: z.string().nullish(),
      is_enabled: z.boolean().nullish(),
      is_paused: z.boolean().nullish(),
      is_user_input_required: z.boolean().nullish(),
      prompt: z.string().nullish(),
    }),
  ),
});

export async function getChannelRewards(slug: string): Promise<ChannelReward[]> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "GET",
      path: `/api/v2/channels/${slug}/rewards`,
      query: [["is_enabled", "true"]],
      body: null,
      auth: "auto",
    },
  });
  const parsed = RewardsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Rewards returned an unexpected shape"));
  return parsed.data.data
    .filter((r) => r.is_enabled !== false)
    .map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description ?? "",
      cost: r.cost,
      color: r.background_color && HEX_COLOR.test(r.background_color) ? r.background_color : null,
      paused: r.is_paused ?? false,
      needsInput: r.is_user_input_required ?? false,
      prompt: r.prompt ?? "",
    }))
    .sort((a, b) => a.cost - b.cost);
}

export async function redeemReward(slug: string, rewardId: string, message?: string): Promise<void> {
  await call("kick_request", {
    request: {
      api: "web",
      method: "POST",
      path: `/api/v2/channels/${slug}/rewards/${rewardId}/redeem`,
      query: [],
      body: { transaction_id: ulid(), ...(message ? { message } : {}) },
      auth: "user",
    },
  });
}
