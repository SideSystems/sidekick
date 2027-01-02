import { useState, type ReactNode } from "react";
import { CalendarDays, Crown, Gift, HeartOff, LayoutGrid, Wallpaper } from "lucide-react";
import { getChannelEvent } from "@/kick/unofficial/events";
import { getHourlyGiftedTop, utcHourStart } from "@/kick/unofficial/leaderboards";
import { useSettled } from "@/hooks/useSettled";
import { ChannelGoals } from "@/features/chat/ChatTopBars";
import { Bell } from "@/components/animate-ui/icons/bell";
import { BellOff } from "@/components/animate-ui/icons/bell-off";
import { ExternalLink } from "@/components/animate-ui/icons/external-link";
import { Heart } from "@/components/animate-ui/icons/heart";
import { User } from "@/components/animate-ui/icons/user";
import { openExternal } from "@/lib/open";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { PartnerBadge } from "@/features/partners/PartnerBadge";
import { useEditableChannels, useIsPartner } from "@/features/partners/partners";
import { useChannelLayout } from "@/features/partners/layout/useChannelLayout";
import { toggleChannelLook, useChannelLook } from "@/features/partners/layout/useChannelLook";
import { SupporterBadge } from "@/features/supporters/SupporterBadge";
import { describeError } from "@/kick/errors";
import type { Channel } from "@/kick/types";
import { follow, reportKickError, unfollow, useLibrary } from "@/features/library/library";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { NowPlaying } from "@/features/integrations/NowPlaying";
import { useWebChannel } from "./useWebChannel";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDropCampaigns, isActiveCampaign } from "@/kick/unofficial/drops";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { setKickNotifications } from "@/kick/unofficial/follows";
import type { ChannelMe } from "@/kick/unofficial/kickEmotes";
import { call } from "@/lib/ipc";
import { cn } from "@/lib/cn";
import { KEY_BASE, KEY_GHOST, KEY_NEUTRAL, KEY_ON, KEY_PRIMARY } from "@/components/buttonStyles";
import { subscriberBadgeFor } from "@/kick/subscriberBadges";

/** The header actions are keycaps (see components/buttonStyles.ts): one height, one radius. */
const NEUTRAL = `${KEY_NEUTRAL} font-medium`;

const ACTION = `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg text-[0.8125rem] ${KEY_BASE} disabled:opacity-60`;
import { useSession } from "@/features/auth/session";
import { useKickSession, useKickSessionPossible } from "@/features/auth/kickSession";
import { t, tn } from "@/i18n";

export function ChannelHeader({
  channel,
  identity,
  offlineDetail = null,
  alone = false,
}: {
  channel: Channel;
  identity: ChannelIdentity;
  /** Offline, this line (followers, last live) replaces the stream title, and the face and the name are larger. */
  offlineDetail?: ReactNode;
  /** Without the partner's blocks under it, so the goals stay here even if one of the blocks has them. */
  alone?: boolean;
}) {
  const slug = channel.slug.toLowerCase();
  const partner = useIsPartner(slug);
  const mayEdit = useEditableChannels()?.some((c) => c.slug.toLowerCase() === slug) ?? false;
  const kickSessionPossible = useKickSessionPossible();
  const following = useLibrary((s) => s.follows.some((f) => f.slug.toLowerCase() === slug));
  const onKick = useLibrary((s) => s.source === "kick");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = channel.live;
  const { shown: lookShown } = useChannelLook(slug);
  // A partner can have them among their blocks instead.
  const goalsInBlock = useChannelLayout(slug)?.blocks.some((b) => b.type === "goals");
  const me = useSession((s) => s.user);
  /** Your own channel: no following or subbing yourself. */
  const own = me !== null && me.id === channel.userId;

  const toggleFollow = async () => {
    setBusy(true);
    setError(null);
    try {
      await (following ? unfollow(slug) : follow(identity));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    // Under a narrow video the buttons and the numbers go on a line of their own, or they would squeeze the title into a column.
    <div className="@container/channel w-full shrink-0">
      <div className="flex items-center gap-4 px-1 motion-safe:animate-[page-in_150ms_var(--ease-out-quick)] @max-[760px]/channel:flex-wrap @max-[760px]/channel:gap-y-3">
        <Avatar src={identity.avatarUrl} name={identity.name} size={offlineDetail ? 84 : 52} live={live !== null} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className={cn("font-display leading-tight font-semibold tracking-[-0.02em]", offlineDetail ? "text-3xl" : "text-xl")}>
              {identity.name}
            </h1>
            {partner && (
              <Link
                href="/partners"
                title={t("SideKick Partners")}
                className="inline-flex rounded-[4px] transition-[filter,scale] duration-150 ease-out-quick hover:brightness-125 active:scale-[0.97]"
              >
                <PartnerBadge size="inline" />
              </Link>
            )}
            <SupporterBadge platform="kick" id={channel.userId} login={null} />
            {live ? (
              <span className="inline-flex items-center gap-2.5">
                <LivePill />
                {live.startedAt && <Uptime startedAt={live.startedAt} />}
              </span>
            ) : (
              <span className="rounded-[4px] bg-raised px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-fog">
                {t("OFFLINE")}
              </span>
            )}
          </div>
          {offlineDetail ? (
            <p className="mt-1 truncate text-[0.8125rem] text-mist">{offlineDetail}</p>
          ) : (
            channel.title && (
              <p className="mt-1 w-fit max-w-full truncate text-[0.8125rem] text-mist" title={channel.title} data-selectable>
                {channel.title}
              </p>
            )
          )}
          {error ? (
            <p className="mt-1.5 text-2xs text-alert">{error}</p>
          ) : (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
              {channel.category && <CategoryChip slug={slug} name={channel.category.name} />}
              {channel.live && channel.category && <DropsChip slug={slug} categoryId={channel.category.id} />}
              <EventChip slug={slug} />
              {channel.live && <GiftRankChip slug={slug} />}
              {channel.live && <StreamTags slug={slug} />}
              <NowPlaying slug={slug} variant="pill" />
            </span>
          )}
        </div>
        <NowPlaying slug={slug} variant="vinyl" />
        <div className="flex shrink-0 flex-col items-end gap-2 @max-[760px]/channel:w-full @max-[760px]/channel:flex-row-reverse @max-[760px]/channel:flex-wrap @max-[760px]/channel:items-center @max-[760px]/channel:justify-between">
          <div data-bp-actions className="flex items-center gap-2">
            {mayEdit && (
              <Link
                href={`/dashboard/${slug}`}
                aria-label={t("Edit this channel's blocks")}
                title={t("Edit this channel's blocks")}
                className={cn(ACTION, KEY_NEUTRAL, "w-9 justify-center")}
              >
                <LayoutGrid className="size-4" />
              </Link>
            )}
            {lookShown !== undefined && (
              <button
                type="button"
                aria-pressed={lookShown}
                aria-label={t("This channel's background")}
                title={lookShown ? t("Turn off this channel's background") : t("Show this channel's background")}
                onClick={() => toggleChannelLook(slug)}
                className={cn(ACTION, KEY_NEUTRAL, "w-9 justify-center [[data-bp]_&]:hidden", !lookShown && "opacity-60")}
              >
                <Wallpaper className="size-4" />
              </button>
            )}
            {!own && <SubscribeButtons slug={channel.slug} />}
            {!own && <KickNotificationsButton slug={slug} disabled={busy} onError={setError} />}
            {own ? null : following ? (
              <button
                type="button"
                onClick={() => void toggleFollow()}
                disabled={busy}
                aria-label={t("Unfollow")}
                title={onKick ? t("Following · click to unfollow") : t("Following · click to remove")}
                className={cn(ACTION, KEY_ON, "group/follow w-9 justify-center")}
              >
                <Heart animateOnHover animateOnTap className="size-4 fill-signal text-signal transition-colors group-hover/follow:hidden" />
                <HeartOff className="hidden size-4 text-alert group-hover/follow:block" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void toggleFollow()}
                disabled={busy}
                title={
                  onKick
                    ? t("Follow on Kick")
                    : kickSessionPossible
                      ? t("Saved in this app. Sign in with Kick to follow on your account.")
                      : t("Saved in this app. Following on your Kick account isn't available on Linux.")
                }
                className={cn(ACTION, KEY_PRIMARY, "px-3.5")}
              >
                <Heart animateOnHover animateOnTap className="size-4" />
                {t("Follow")}
              </button>
            )}
            <button
              type="button"
              aria-label={t("Open on kick.com")}
              title={t("Open on kick.com")}
              onClick={() => void openExternal(`https://kick.com/${encodeURIComponent(channel.slug)}`)}
              className={cn(ACTION, KEY_GHOST, "w-9 justify-center")}
            >
              <ExternalLink animateOnHover animateOnTap className="size-4" />
            </button>
          </div>
          {live && <LiveStats viewers={live.viewers} subscribers={channel.subscribers} />}
          {(alone || !goalsInBlock) && <ChannelGoals slug={slug} />}
        </div>
      </div>
    </div>
  );
}

/**
 * kick.com's bell of a followed channel: whether Kick notifies the account (its phone app too). SideKick's own notifications have
 * their settings. Only with the follows on Kick, and once Kick has said how the bell is set.
 */
function KickNotificationsButton({
  slug,
  disabled,
  onError,
}: {
  slug: string;
  /** While a follow is on its way: Kick has no bell for it yet. */
  disabled: boolean;
  onError: (message: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const followingOnKick = useLibrary((s) => s.source === "kick" && s.follows.some((f) => f.slug.toLowerCase() === slug));
  const me = useChannelMe(slug);
  // After a failed read the last state may be from before the follow: no bell until Kick answers.
  const on = me.isError ? null : (me.data?.notifications ?? null);
  const [busy, setBusy] = useState(false);
  if (!followingOnKick || on === null) return null;

  const toggle = async () => {
    setBusy(true);
    onError(null);
    try {
      await setKickNotifications(slug, !on);
      queryClient.setQueryData<ChannelMe>(["channel-me", slug], (me) => (me ? { ...me, notifications: !on } : me));
      // A read that began before the change would bring the old state back, and may carry a new ban: start it over.
      void queryClient.invalidateQueries({ queryKey: ["channel-me", slug] });
    } catch (e) {
      reportKickError(e);
      onError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const Icon = on ? Bell : BellOff;
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={disabled || busy}
      aria-pressed={on}
      aria-label={t("Kick notifications")}
      title={on ? t("Kick notifies you about this channel · click to turn off") : t("Kick notifications are off · click to turn on")}
      className={cn(ACTION, on ? KEY_ON : KEY_NEUTRAL, "w-9 justify-center")}
    >
      <Icon animateOnHover animateOnTap className={cn("size-4", on ? "text-signal" : "text-fog")} />
    </button>
  );
}

/**
 * Subscribe, Gift subs and Follow on their own, for the player's top bar in Big Picture. The same buttons and the same rules as in the
 * channel header: none on your own channel, and following is saved in the app when there is no Kick sign-in.
 */
export function ChannelActions({ slug, identity }: { slug: string; identity: ChannelIdentity }) {
  const lower = slug.toLowerCase();
  const following = useLibrary((s) => s.follows.some((f) => f.slug.toLowerCase() === lower));
  const me = useSession((s) => s.user);
  const [busy, setBusy] = useState(false);
  const [bellError, setBellError] = useState<string | null>(null);
  if (me !== null && me.id === identity.userId) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      await (following ? unfollow(lower) : follow(identity));
    } catch {
      // The channel header shows the reason; here the button simply stays as it was.
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-bp-actions className="pointer-events-auto flex items-center gap-2.5">
      {bellError && (
        <p role="alert" className="max-w-80 text-base text-alert">
          {bellError}
        </p>
      )}
      <SubscribeButtons slug={slug} />
      <KickNotificationsButton slug={lower} disabled={busy} onError={setBellError} />
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={following}
        className={cn(ACTION, following ? KEY_ON : KEY_PRIMARY, "px-3.5")}
      >
        <Heart animateOnHover animateOnTap className={cn("size-4", following && "fill-signal text-signal")} />
        {following ? t("Following") : t("Follow")}
      </button>
    </div>
  );
}

/** Under the actions, as on kick.com: viewers (updated by `useChannel` via the official API) and subscribers. */
function LiveStats({ viewers, subscribers }: { viewers: number; subscribers: number | null }) {
  return (
    <div className="flex items-center gap-4 pr-1 text-[0.9375rem] text-mist tabular">
      <span className="inline-flex items-center gap-1.5" title={t("Watching now")}>
        <User animateOnHover animateOnTap className="size-[18px] text-signal" />
        <AnimatedNumber value={viewers} className="font-bold text-paper" />
      </span>
      {subscribers !== null && (
        <span className="inline-flex items-center gap-1.5" title={t("Subscribers")}>
          <Crown className="size-[18px] text-signal" />
          <span className="font-bold text-paper">{subscribers.toLocaleString()}</span>
        </span>
      )}
    </div>
  );
}

/** The stream's category; links to its page once the website API tells us its slug. */
function CategoryChip({ slug, name }: { slug: string; name: string }) {
  const categorySlug = useWebChannel(slug).data?.about.recentCategories.find((c) => c.name === name)?.slug;
  const className = "inline-flex rounded-full bg-signal-soft px-2 py-0.5 text-2xs font-medium text-signal";
  if (!categorySlug) return <span className={className}>{name}</span>;
  return (
    <Link href={`/category/${categorySlug}`} className={`${className} transition-colors hover:bg-signal hover:text-signal-ink`}>
      {name}
    </Link>
  );
}

/** "Drops" when watching this stream counts toward an active campaign. */
function DropsChip({ slug, categoryId }: { slug: string; categoryId: number }) {
  const campaigns = useQuery({
    queryKey: ["drops", "campaigns"],
    queryFn: getDropCampaigns,
    staleTime: 5 * 60_000,
  }).data;
  const campaign = campaigns?.find(
    (c) =>
      isActiveCampaign(c) &&
      c.category?.id === categoryId &&
      (c.channels.length === 0 || c.channels.some((ch) => ch.slug.toLowerCase() === slug)),
  );
  return campaign ? <DropsLink href="/drops" name={campaign.name} /> : null;
}

export function DropsLink({ href, name }: { href: string; name: string }) {
  return (
    <Link
      href={href}
      title={`Drops: ${name}`}
      className="inline-flex items-center gap-1 rounded-full bg-amber/15 px-2 py-0.5 text-2xs font-semibold text-amber transition-colors hover:bg-amber/25"
    >
      <Gift className="size-3" />
      {t("Drops")}
    </Link>
  );
}

/** The Kick event the channel takes part in (kick.com/events), while it is on or coming up. */
const GIFT_TOP_REFRESH_MS = 2 * 60_000;

/** "#2 in gifted subs this hour" (or last hour, when not in this one yet), as kick.com shows it. Only for the hourly top 10. */
function GiftRankChip({ slug }: { slug: string }) {
  const channelId = useWebChannel(slug).data?.channelId;
  const enabled = useSettled(channelId) && channelId !== undefined;
  const now = new Date();
  const board = (hoursAgo: number) => {
    const start = utcHourStart(now, hoursAgo);
    // One board per hour, shared by every channel page.
    return { queryKey: ["gifted-hourly", start], queryFn: () => getHourlyGiftedTop(start), enabled, staleTime: GIFT_TOP_REFRESH_MS };
  };
  const thisHour = useQuery({ ...board(0), refetchInterval: GIFT_TOP_REFRESH_MS }).data?.get(channelId ?? -1);
  const lastHour = useQuery({ ...board(1), enabled: enabled && !thisHour, staleTime: 30 * 60_000 }).data?.get(channelId ?? -1);
  const place = thisHour ?? lastHour;
  if (!place) return null;
  return (
    <span
      title={tn(place.count, "{count} gifted sub", "{count} gifted subs")}
      className="inline-flex items-center gap-1 rounded-full bg-signal-soft px-2 py-0.5 text-2xs font-semibold text-signal tabular"
    >
      <Gift className="size-3 shrink-0" />
      {thisHour ? t("#{rank} in gifted subs this hour", { rank: place.rank }) : t("#{rank} in gifted subs last hour", { rank: place.rank })}
    </span>
  );
}

function EventChip({ slug }: { slug: string }) {
  const channelId = useWebChannel(slug).data?.channelId;
  const event = useQuery({
    queryKey: ["channel-event", channelId],
    queryFn: () => getChannelEvent(channelId!),
    enabled: useSettled(channelId) && channelId !== undefined,
    staleTime: 10 * 60_000,
  }).data;
  if (!event || event.phase === "ended") return null;
  return (
    <Link
      href={`/events/${event.slug}`}
      title={t("Part of the event {v1}", { v1: event.title })}
      className="inline-flex max-w-56 items-center gap-1 rounded-full bg-signal-soft py-0.5 pr-2 pl-0.5 text-2xs font-semibold text-signal transition-colors hover:bg-signal hover:text-signal-ink"
    >
      {event.logoUrl ? (
        <img src={event.logoUrl} alt="" className="size-4 shrink-0 rounded-full object-cover" />
      ) : (
        <CalendarDays className="ml-1 size-3 shrink-0" />
      )}
      <span className="truncate">{event.title}</span>
    </Link>
  );
}

const languageNames = new Intl.DisplayNames(undefined, { type: "language" });

function languageName(code: string): string {
  try {
    return languageNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The tags the streamer (or a moderator) set on this stream, plus its language and 18+, like kick.com. */
function StreamTags({ slug }: { slug: string }) {
  const about = useWebChannel(slug).data?.about;
  if (!about) return null;
  const chip = "inline-flex rounded-full bg-raised px-2 py-0.5 text-2xs font-medium text-mist ring-1 ring-white/[0.05]";
  return (
    <>
      {about.mature && <span className={`${chip} text-alert`}>18+</span>}
      {about.language && <span className={chip}>{languageName(about.language)}</span>}
      {about.tags.map((tag) => (
        <span key={tag} className={chip}>
          {tag}
        </span>
      ))}
    </>
  );
}

/**
 * Subscribe and Gift subs. Payment happens on kick.com's subscribe page, in the
 * browser you're signed in with (the app never handles cards). Subscribed, the
 * button shows how long.
 */
function SubscribeButtons({ slug }: { slug: string }) {
  const session = useKickSession((s) => s.status);
  const months = useChannelMe(slug).data?.subMonths ?? 0;
  const page = `https://kick.com/${encodeURIComponent(slug)}/subscribe`;
  // In an app window signed in as you; the browser when there's no kick.com session.
  const open = () => {
    if (session !== "connected") {
      void openExternal(page);
      return;
    }
    void call("open_kick_subscribe", { slug }).catch(() => openExternal(page));
  };
  const subscribed = months > 0;
  const badges = useWebChannel(slug).data?.subscriberBadges ?? [];
  const badge = subscribed ? subscriberBadgeFor(months, badges) : null;
  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label={t("Gift subs")}
        title={t("Gift subs")}
        className={cn(ACTION, NEUTRAL, "w-9 justify-center")}
      >
        <Gift className="size-4" />
      </button>
      <button
        type="button"
        onClick={open}
        title={
          subscribed ? t("Subscribed for {months} {v2}", { months: months, v2: months === 1 ? t("month") : t("months") }) : t("Subscribe")
        }
        className={cn(ACTION, NEUTRAL, "px-3")}
      >
        {badge ? <img src={badge} alt="" className="size-4 object-contain" /> : <Crown className="size-4" />}
        {subscribed ? (
          <>
            {t("Subscribed")}{" "}
            <span className="text-fog tabular">
              {months} {t("mo")}
            </span>
          </>
        ) : (
          t("Subscribe")
        )}
      </button>
    </>
  );
}
