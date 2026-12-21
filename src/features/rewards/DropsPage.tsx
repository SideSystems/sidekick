import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { Gift } from "lucide-react";
import { Check } from "@/components/animate-ui/icons/check";
import { ExternalLink } from "@/components/animate-ui/icons/external-link";
import { Link2 } from "@/components/animate-ui/icons/link-2";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo } from "@/lib/format";
import { describeError } from "@/kick/errors";
import {
  claimDrop,
  getDropCampaigns,
  getDropProgress,
  isActiveCampaign,
  mergeCampaignProgress,
  type DropCampaign,
  type DropReward,
} from "@/kick/unofficial/drops";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { signIn } from "@/features/auth/session";
import { PageHeader, Tabs } from "./pageParts";
import { t } from "@/i18n";

type Tab = "campaigns" | "inventory";

/** Kick Drops: live campaigns to watch for, and the inventory to claim rewards from. */
export function DropsPage() {
  const [tab, setTab] = useState<Tab>("campaigns");
  return (
    <Panel>
      <div
        data-bp-page
        className="mx-auto flex max-w-[1200px] flex-col gap-6 px-8 py-8 [[data-bp]_&]:max-w-[1600px] [[data-bp]_&]:px-10 [[data-bp]_&]:pb-24"
      >
        <PageHeader
          icon={<Gift />}
          title={t("Drops")}
          subtitle={t("Watch streams in a campaign to earn rewards. Progress counts while you watch here too.")}
        >
          <Tabs
            value={tab}
            onChange={setTab}
            options={[
              ["campaigns", "Campaigns"],
              ["inventory", "Inventory"],
            ]}
          />
        </PageHeader>
        {tab === "campaigns" ? <Campaigns /> : <Inventory />}
      </div>
    </Panel>
  );
}

function useDropsProgress() {
  const session = useKickSession((s) => s.status);
  return useQuery({
    queryKey: ["drops", "progress"],
    queryFn: getDropProgress,
    enabled: session === "connected",
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

function useClaimDrop() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ reward, campaign }: { reward: DropReward; campaign: DropCampaign }) => claimDrop(reward.id, campaign.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["drops", "progress"] }),
  });
}

function Campaigns() {
  const campaigns = useQuery({ queryKey: ["drops", "campaigns"], queryFn: getDropCampaigns, staleTime: 5 * 60_000 });
  const progress = useDropsProgress();
  const claim = useClaimDrop();
  if (campaigns.error) return <ErrorLine error={campaigns.error} onRetry={() => void campaigns.refetch()} />;
  if (!campaigns.data) return <CampaignSkeletons />;
  const active = mergeCampaignProgress(
    campaigns.data.filter((c) => isActiveCampaign(c)),
    progress.data,
  );
  if (active.length === 0) return <p className="text-[0.8125rem] text-fog">{t("No drops campaigns are running right now.")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {claim.error && (
        <p className="text-xs text-alert">
          {t("Couldn't claim:")} {describeError(claim.error)}
        </p>
      )}
      {active.map((campaign) => (
        <CampaignCard key={campaign.id} campaign={campaign} showChannels>
          <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin] [[data-bp]_&]:flex-wrap [[data-bp]_&]:gap-5 [[data-bp]_&]:overflow-visible">
            {campaign.rewards.map((reward) => {
              const claimable = reward.progress >= 1 && !reward.claimed;
              return (
                <RewardTile
                  key={reward.id}
                  reward={reward}
                  action={
                    claimable && (
                      <Button size="sm" variant="primary" disabled={claim.isPending} onClick={() => claim.mutate({ reward, campaign })}>
                        {t("Claim")}
                      </Button>
                    )
                  }
                />
              );
            })}
          </div>
        </CampaignCard>
      ))}
    </div>
  );
}

function CampaignCard({
  campaign,
  showChannels = false,
  children,
}: {
  campaign: DropCampaign;
  showChannels?: boolean;
  children?: React.ReactNode;
}) {
  const now = useNow();
  const ends = campaign.endsAt ? Date.parse(campaign.endsAt) : null;
  return (
    <article className="flex flex-col gap-4 rounded-2xl bg-raised/50 p-5 ring-1 ring-white/[0.04] [[data-bp]_&]:gap-6 [[data-bp]_&]:rounded-3xl [[data-bp]_&]:p-8">
      <div className="flex gap-4">
        <div className="aspect-[3/4] w-16 shrink-0 overflow-hidden rounded-lg [[data-bp]_&]:w-28 [[data-bp]_&]:rounded-xl bg-raised ring-1 ring-white/[0.06]">
          {campaign.category?.imageUrl && (
            <img src={campaign.category.imageUrl} alt="" draggable={false} className="size-full object-cover" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-center gap-2 text-2xs text-fog">
            {campaign.organization?.logoUrl && (
              <img src={campaign.organization.logoUrl} alt="" className="size-4 rounded-sm object-contain" />
            )}
            {campaign.organization?.name}
            {campaign.category && (
              <>
                <span>·</span>
                <Link href={`/category/${campaign.category.slug}`} className="font-medium text-mist hover:text-signal">
                  {campaign.category.name}
                </Link>
              </>
            )}
          </div>
          <h3 className="truncate text-base font-semibold tracking-[-0.01em] text-paper [[data-bp]_&]:font-display [[data-bp]_&]:text-3xl [[data-bp]_&]:font-bold">
            {campaign.name}
          </h3>
          <p className="text-xs text-fog">
            {ends !== null && (ends > now ? t("Ends {v1}", { v1: formatAgo(ends, now) }) : t("Ended {v1}", { v1: formatAgo(ends, now) }))}
            {" · "}
            {campaign.channels.length > 0
              ? t("{length} participating channels", { length: campaign.channels.length })
              : t("Any channel in this category")}
            {campaign.watchedMinutes > 0 && (
              <>
                {" · "}
                <span className="font-medium text-signal tabular">
                  {minutesLabel(campaign.watchedMinutes)} {t("watched")}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-2">
          {campaign.connectUrl && isActiveCampaign(campaign) && (
            <Button
              size="sm"
              onClick={() => void openExternal(campaign.connectUrl as string)}
              title={t("Link your game account to receive rewards")}
            >
              <Link2 animateOnHover animateOnTap className="size-3.5" />
              {t("Connect")}
            </Button>
          )}
          {campaign.url && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openExternal(campaign.url as string)}
              title={t("Campaign details on kick.com")}
            >
              <ExternalLink animateOnHover animateOnTap className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      {children ?? (
        <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin] [[data-bp]_&]:flex-wrap [[data-bp]_&]:gap-5 [[data-bp]_&]:overflow-visible">
          {campaign.rewards.map((reward) => (
            <RewardTile key={reward.id} reward={reward} />
          ))}
        </div>
      )}
      {(showChannels || !children) && campaign.channels.length > 0 && <ChannelStrip campaign={campaign} />}
    </article>
  );
}

function minutesLabel(minutes: number): string {
  return minutes >= 60 ? `${Math.round((minutes / 60) * 10) / 10} h` : t("{minutes} min", { minutes: minutes });
}

function RewardTile({ reward, action }: { reward: DropReward; action?: React.ReactNode }) {
  const pct = Math.min(100, Math.max(0, Math.floor(reward.progress * 100)));
  return (
    <div className="flex w-[132px] shrink-0 flex-col gap-2 rounded-xl bg-ink/60 p-2.5 ring-1 ring-white/[0.04] [[data-bp]_&]:w-48 [[data-bp]_&]:gap-3 [[data-bp]_&]:rounded-2xl [[data-bp]_&]:p-4">
      <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-raised">
        {reward.imageUrl ? (
          <img
            src={reward.imageUrl}
            alt=""
            loading="lazy"
            draggable={false}
            className={cn("size-full object-contain p-2", reward.claimed && "opacity-50")}
          />
        ) : (
          <Gift className="size-8 text-fog" />
        )}
        {reward.claimed && (
          <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-signal text-signal-ink">
            <Check animateOnHover animateOnTap className="size-3.5" strokeWidth={3} />
          </span>
        )}
      </div>
      <p className="line-clamp-2 min-h-[2lh] text-xs leading-snug font-medium text-paper [[data-bp]_&]:text-base" title={reward.name}>
        {reward.name}
      </p>
      <div className="flex flex-col gap-1">
        <div className="h-1.5 overflow-hidden rounded-full bg-seam-strong">
          <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${reward.progress * 100}%` }} />
        </div>
        <p className="text-[0.625rem] text-fog tabular [[data-bp]_&]:text-sm">
          {reward.claimed ? (
            <span className="font-medium text-signal">{t("Claimed")}</span>
          ) : reward.progress >= 1 ? (
            <span className="font-medium text-signal">100% · {minutesLabel(reward.requiredMinutes)}</span>
          ) : reward.progress > 0 ? (
            <>
              <span className="font-medium text-paper">{pct}%</span>
              {" · "}
              {minutesLabel(reward.watchedMinutes)} / {minutesLabel(reward.requiredMinutes)}
            </>
          ) : (
            <>{minutesLabel(reward.requiredMinutes)}</>
          )}
        </p>
      </div>
      {action}
    </div>
  );
}

const STRIP_MAX = 12;

function ChannelStrip({ campaign }: { campaign: DropCampaign }) {
  const shown = campaign.channels.slice(0, STRIP_MAX);
  return (
    <div className="flex flex-wrap items-center gap-1.5 [[data-bp]_&]:gap-3 p-1">
      {shown.map((channel) => (
        <Link
          key={channel.slug}
          href={`/c/${channel.slug}`}
          title={channel.username}
          className="inline-flex items-center gap-1.5 rounded-full bg-ink/60 py-0.5 pr-2.5 pl-0.5 text-2xs font-medium text-mist [[data-bp]_&]:gap-2.5 [[data-bp]_&]:py-1 [[data-bp]_&]:pr-4 [[data-bp]_&]:pl-1 [[data-bp]_&]:text-base ring-1 ring-white/[0.04] transition-colors hover:bg-hover hover:text-paper"
        >
          <Avatar src={channel.avatarUrl} name={channel.username} size={28} />
          {channel.username}
        </Link>
      ))}
      {campaign.channels.length > STRIP_MAX && (
        <span className="text-2xs text-fog">
          +{campaign.channels.length - STRIP_MAX} {t("more")}
        </span>
      )}
    </div>
  );
}

function Inventory() {
  const session = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const progress = useDropsProgress();
  const claim = useClaimDrop();

  if (session !== "connected") {
    return (
      <Notice
        title={kickSessionPossible ? t("Sign in to kick.com to see your drops") : noKickSessionOnLinuxHint()}
        action={
          kickSessionPossible && (
            <Button variant="primary" size="sm" onClick={() => void signIn()}>
              {t("Sign in")}
            </Button>
          )
        }
      >
        {t("Drops progress is kept on your Kick account.")}
      </Notice>
    );
  }
  if (progress.error) return <ErrorLine error={progress.error} onRetry={() => void progress.refetch()} />;
  if (!progress.data) return <CampaignSkeletons />;
  if (progress.data.length === 0)
    return <p className="text-[0.8125rem] text-fog">{t("No drops progress yet. Watch a channel in a campaign to start.")}</p>;

  const sorted = [...progress.data].sort((a, b) => Number(isActiveCampaign(b)) - Number(isActiveCampaign(a)));
  return (
    <div className="flex flex-col gap-4">
      {claim.error && (
        <p className="text-xs text-alert">
          {t("Couldn't claim:")} {describeError(claim.error)}
        </p>
      )}
      {sorted.map((campaign) => (
        <CampaignCard key={campaign.id} campaign={campaign}>
          <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin] [[data-bp]_&]:flex-wrap [[data-bp]_&]:gap-5 [[data-bp]_&]:overflow-visible">
            {campaign.rewards.map((reward) => {
              const claimable = reward.progress >= 1 && !reward.claimed;
              return (
                <RewardTile
                  key={reward.id}
                  reward={reward}
                  action={
                    claimable && (
                      <Button size="sm" variant="primary" disabled={claim.isPending} onClick={() => claim.mutate({ reward, campaign })}>
                        {t("Claim")}
                      </Button>
                    )
                  }
                />
              );
            })}
          </div>
        </CampaignCard>
      ))}
    </div>
  );
}

function CampaignSkeletons() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      {[0, 1].map((i) => (
        <Skeleton key={i} className="h-60 w-full rounded-2xl" />
      ))}
    </div>
  );
}

export function ErrorLine({ error, onRetry }: { error: unknown; onRetry(): void }) {
  return (
    <div className="flex items-center gap-3 text-[0.8125rem] text-fog">
      {describeError(error)}
      <Button size="sm" onClick={onRetry}>
        {t("Try again")}
      </Button>
    </div>
  );
}
