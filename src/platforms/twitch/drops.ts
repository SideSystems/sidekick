/**
 * UNDOCUMENTED: Twitch Drops campaigns from the web GQL, no sign-in needed. Twitch gives apps neither the viewer's progress nor
 * claiming: progress is read from twitch.tv's own inventory page (web.ts), and claiming opens it.
 */
import { z } from "zod";
import type { DropCampaign, DropChannel } from "@/kick/unofficial/drops";
import { mergeCampaignProgress, safeUrl } from "@/kick/unofficial/drops";
import { channelKey } from "@/lib/channelKey";
import { twitchCategorySlug } from "./directory";
import { twitchGql } from "./gql";

export interface TwitchDropCampaign extends DropCampaign {
  /** How many channels take part; null = any channel in the category. `channels` holds only the live ones Twitch listed. */
  channelCount: number | null;
}

const CampaignSchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
  status: z.string().nullish(),
  startAt: z.string().nullish(),
  endAt: z.string().nullish(),
  detailsURL: z.string().nullish(),
  accountLinkURL: z.string().nullish(),
  owner: z.object({ name: z.string().nullish() }).nullish(),
  game: z
    .object({
      id: z.string(),
      name: z.string(),
      displayName: z.string().nullish(),
      slug: z.string().nullish(),
      boxArtURL: z.string().nullish(),
    })
    .nullish(),
  allow: z.object({ channels: z.array(z.unknown()).nullish() }).nullish(),
  timeBasedDrops: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullish(),
        requiredMinutesWatched: z.number().nullish(),
        /** Only in the viewer's inventory. */
        self: z.object({ currentMinutesWatched: z.number().nullish(), isClaimed: z.boolean().nullish() }).nullish(),
        benefitEdges: z
          .array(
            z.object({
              benefit: z
                .object({ name: z.string().nullish(), imageAssetURL: z.string().nullish(), distributionType: z.string().nullish() })
                .nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});

const CAMPAIGN_FIELDS = `id name status startAt endAt detailsURL accountLinkURL owner { name }
  game { id name displayName slug boxArtURL(width: 285, height: 380) } allow { channels { id } }
  timeBasedDrops { id name requiredMinutesWatched benefitEdges { benefit { name imageAssetURL distributionType } } }`;

/** Twitch's usual slug of a category, for the inventory, which may leave it out. */
const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** null for a campaign that watching earns nothing in (rewards for subscribing only), or of an unknown shape. */
function toCampaign(raw: unknown): TwitchDropCampaign | null {
  const parsed = CampaignSchema.safeParse(raw);
  if (!parsed.success) return null;
  const c = parsed.data;
  const rewards = (c.timeBasedDrops ?? []).flatMap((drop) => {
    const requiredMinutes = drop.requiredMinutesWatched ?? 0;
    if (requiredMinutes <= 0) return [];
    const claimed = drop.self?.isClaimed ?? false;
    const watchedMinutes = claimed ? requiredMinutes : Math.min(requiredMinutes, drop.self?.currentMinutesWatched ?? 0);
    const benefits = (drop.benefitEdges ?? []).flatMap((e) => (e.benefit ? [e.benefit] : []));
    return {
      id: drop.id,
      name: benefits.flatMap((b) => b.name || []).join(", ") || drop.name || "",
      imageUrl: safeUrl(benefits[0]?.imageAssetURL),
      requiredMinutes,
      watchedMinutes,
      progress: watchedMinutes / requiredMinutes,
      claimed,
    };
  });
  if (rewards.length === 0) return null;
  const url = safeUrl(c.detailsURL);
  const needsAccount = !(c.timeBasedDrops ?? []).some((d) =>
    d.benefitEdges?.some((e) => e.benefit?.distributionType === "BADGE" || e.benefit?.distributionType === "EMOTE"),
  );
  return {
    id: c.id,
    name: c.name ?? "",
    status: (c.status ?? "").toLowerCase(),
    startsAt: c.startAt ?? null,
    endsAt: c.endAt ?? null,
    category: c.game
      ? {
          id: Number(c.game.id),
          name: c.game.displayName || c.game.name,
          slug: twitchCategorySlug(c.game.slug || slugOf(c.game.name)),
          imageUrl: safeUrl(c.game.boxArtURL),
        }
      : null,
    organization: c.owner?.name ? { name: c.owner.name, logoUrl: null } : null,
    channels: [],
    channelCount: c.allow?.channels?.length || null,
    rewards: rewards.sort((a, b) => a.requiredMinutes - b.requiredMinutes),
    watchedMinutes: Math.max(...rewards.map((r) => r.watchedMinutes)),
    url,
    // Campaigns without an account to link put any page here.
    connectUrl: needsAccount ? safeUrl(c.accountLinkURL) : null,
  };
}

const ChannelCampaignsSchema = z.object({ viewerDropCampaigns: z.array(z.unknown()).nullish() }).nullish();

const OverviewSchema = z.object({
  data: z.object({
    games: z.object({
      edges: z.array(
        z.object({
          node: z
            .object({
              streams: z
                .object({
                  edges: z
                    .array(
                      z.object({
                        node: z
                          .object({
                            broadcaster: z
                              .object({
                                login: z.string(),
                                displayName: z.string().nullish(),
                                profileImageURL: z.string().nullish(),
                                channel: ChannelCampaignsSchema,
                              })
                              .nullish(),
                          })
                          .nullish(),
                      }),
                    )
                    .nullish(),
                })
                .nullish(),
            })
            .nullish(),
        }),
      ),
    }),
  }),
});

/** Each campaign once, with the live channels it was found on; games before streamers' own campaigns, soonest to end first. */
export function parseTwitchDropCampaigns(raw: unknown): TwitchDropCampaign[] {
  const parsed = OverviewSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch drops: unexpected answer");
  const byId = new Map<string, TwitchDropCampaign>();
  for (const { node: game } of parsed.data.data.games.edges) {
    for (const { node: stream } of game?.streams?.edges ?? []) {
      const who = stream?.broadcaster;
      if (!who) continue;
      const channel: DropChannel = {
        slug: channelKey("twitch", who.login),
        username: who.displayName || who.login,
        avatarUrl: safeUrl(who.profileImageURL),
      };
      for (const rawCampaign of who.channel?.viewerDropCampaigns ?? []) {
        const campaign = toCampaign(rawCampaign);
        if (!campaign) continue;
        const known = byId.get(campaign.id) ?? campaign;
        byId.set(known.id, known);
        if (!known.channels.some((c) => c.slug === channel.slug)) known.channels.push(channel);
      }
    }
  }
  const ends = (c: DropCampaign) => (c.endsAt ? Date.parse(c.endsAt) : Infinity);
  return [...byId.values()].sort((a, b) => Number(b.category !== null) - Number(a.category !== null) || ends(a) - ends(b) || 0);
}

// shortcut: Twitch has no public list of all campaigns, so this asks two streams with drops in each of the 100 most watched
// categories. A campaign with nobody live there is missing; page through more categories if that matters.
const OVERVIEW_QUERY = `{ games(first: 100) { edges { node { streams(first: 2, options: { systemFilters: [DROPS_ENABLED] }) { edges { node {
  broadcaster { login displayName profileImageURL(width: 70) channel { viewerDropCampaigns { ${CAMPAIGN_FIELDS} } } }
} } } } } } }`;

export async function getTwitchDropCampaigns(): Promise<TwitchDropCampaign[]> {
  return parseTwitchDropCampaigns(await twitchGql(OVERVIEW_QUERY));
}

const ChannelSchema = z.object({ data: z.object({ channel: ChannelCampaignsSchema }) });

export function parseTwitchChannelDrops(raw: unknown): TwitchDropCampaign[] {
  const parsed = ChannelSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch drops: unexpected answer");
  return (parsed.data.data.channel?.viewerDropCampaigns ?? []).flatMap((c) => toCampaign(c) ?? []);
}

/** The campaigns watching this channel counts toward right now. */
export async function getTwitchChannelDrops(login: string): Promise<TwitchDropCampaign[]> {
  return parseTwitchChannelDrops(
    await twitchGql(`query($login: String!) { channel(name: $login) { viewerDropCampaigns { ${CAMPAIGN_FIELDS} } } }`, { login }),
  );
}

const InventorySchema = z.object({ dropCampaignsInProgress: z.array(z.unknown()).nullish() });

/** The viewer's campaigns with progress, from the inventory twitch.tv's page loaded. */
export function parseTwitchInventory(raw: unknown): TwitchDropCampaign[] {
  const parsed = InventorySchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch inventory: unexpected answer");
  return (parsed.data.dropCampaignsInProgress ?? []).flatMap((c) => toCampaign(c) ?? []);
}

/** The overview with the viewer's progress, and the campaigns they started that the overview missed. */
export function withTwitchProgress(
  campaigns: TwitchDropCampaign[],
  inventory: TwitchDropCampaign[] | null | undefined,
): TwitchDropCampaign[] {
  const known = new Set(campaigns.map((c) => c.id));
  return [...mergeCampaignProgress(campaigns, inventory ?? undefined), ...(inventory ?? []).filter((c) => !known.has(c.id))];
}
