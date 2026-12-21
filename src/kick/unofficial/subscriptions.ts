/**
 * UNDOCUMENTED: kick.com/api/v2/user/subscriptions — the signed-in user's
 * channel subscriptions (website session). Payment details are dropped here.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { kickImage } from "./featured";
import { t } from "@/i18n";

export interface Subscription {
  slug: string;
  username: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  /** "active" renews; "canceled" runs until `expiresAt`. */
  status: string;
  startedAt: string | null;
  expiresAt: string | null;
  gifted: boolean;
}

const EntrySchema = z.object({
  status: z.string().nullish(),
  created_at: z.string().nullish(),
  expires_at: z.string().nullish(),
  channel: z.object({
    slug: z.string(),
    username: z.string().nullish(),
    profile_image: z.string().nullish(),
    banner_image: z.object({ src: z.string().nullish() }).nullish(),
  }),
});

const ResponseSchema = z.object({
  subscriptions: z.array(EntrySchema).nullish(),
  new_subscriptions: z.array(EntrySchema).nullish(),
  new_gifts: z.array(EntrySchema).nullish(),
});

export async function getMySubscriptions(): Promise<Subscription[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: "/api/v2/user/subscriptions", query: [], body: null, auth: "user" },
  });
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Subscriptions returned an unexpected shape"));
  const toSub =
    (gifted: boolean) =>
    (e: z.infer<typeof EntrySchema>): Subscription => ({
      slug: e.channel.slug,
      username: e.channel.username || e.channel.slug,
      avatarUrl: kickImage(e.channel.profile_image),
      bannerUrl: kickImage(e.channel.banner_image?.src),
      status: e.status ?? "",
      startedAt: e.created_at ?? null,
      expiresAt: e.expires_at ?? null,
      gifted,
    });
  const all = [
    ...(parsed.data.new_subscriptions ?? []).map(toSub(false)),
    ...(parsed.data.subscriptions ?? []).map(toSub(false)),
    ...(parsed.data.new_gifts ?? []).map(toSub(true)),
  ];
  // Active first, then by soonest expiry.
  return all.sort(
    (a, b) =>
      Number(b.status === "active") - Number(a.status === "active") ||
      (Date.parse(a.expiresAt ?? "") || Infinity) - (Date.parse(b.expiresAt ?? "") || Infinity),
  );
}

export interface SubscriptionDetails {
  /** Months subscribed in total (what the sub badge counts). */
  months: number;
  followingSince: string | null;
  /** Subs you've gifted in this channel, all time. */
  giftedSubs: number;
  /** "stripe", "gift", … */
  origin: string | null;
}

const MeSchema = z.object({
  following_since: z.string().nullish(),
  subscription: z.object({ duration: z.number().nullish(), origin: z.string().nullish() }).nullish(),
  leaderboards: z.object({ gifts: z.object({ quantity: z.number().nullish() }).nullish() }).nullish(),
});

/** Your standing in one channel (kick.com/api/v2/channels/{slug}/me): sub length, gifts, follow age. */
export async function getSubscriptionDetails(slug: string): Promise<SubscriptionDetails> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/me`, query: [], body: null, auth: "user" },
  });
  const parsed = MeSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Channel standing returned an unexpected shape"));
  const d = parsed.data;
  return {
    months: d.subscription?.duration ?? 0,
    followingSince: d.following_since ?? null,
    giftedSubs: d.leaderboards?.gifts?.quantity ?? 0,
    origin: d.subscription?.origin ?? null,
  };
}
