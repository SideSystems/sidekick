import type { DropCampaign } from "@/kick/unofficial/drops";

/** One tile of the Drops grid: a category with all its campaigns, or a streamer's own campaign, which has no category. */
export interface DropGroup<C extends DropCampaign = DropCampaign> {
  key: string;
  name: string;
  imageUrl: string | null;
  category: DropCampaign["category"];
  campaigns: C[];
}

/** In the order the campaigns come in; within a tile too. */
export function groupDrops<C extends DropCampaign>(campaigns: readonly C[]): DropGroup<C>[] {
  const groups = new Map<string, DropGroup<C>>();
  for (const campaign of campaigns) {
    const { category } = campaign;
    const key = category?.slug ?? `campaign:${campaign.id}`;
    const known = groups.get(key);
    if (known) known.campaigns.push(campaign);
    else
      groups.set(key, {
        key,
        name: category?.name ?? campaign.name,
        imageUrl: category ? category.imageUrl : (campaign.rewards[0]?.imageUrl ?? null),
        category,
        campaigns: [campaign],
      });
  }
  return [...groups.values()];
}

/** Watched for already, with a reward still to earn or claim. */
export const isStarted = (c: DropCampaign): boolean =>
  (c.watchedMinutes > 0 || c.rewards.some((r) => r.progress > 0)) && c.rewards.some((r) => !r.claimed);

const fold = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Finds by game, campaign, company, reward or channel. */
export function matchesDrops(group: DropGroup, query: string): boolean {
  const needle = fold(query.trim());
  if (!needle) return true;
  return [
    group.name,
    ...group.campaigns.flatMap((c) => [
      c.name,
      c.organization?.name ?? "",
      ...c.rewards.map((r) => r.name),
      ...c.channels.map((ch) => ch.username),
    ]),
  ].some((text) => fold(text).includes(needle));
}
