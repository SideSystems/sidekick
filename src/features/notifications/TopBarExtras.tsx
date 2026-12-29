import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { Flame, Gift } from "lucide-react";
import { Bell } from "@/components/animate-ui/icons/bell";
import { BellOff } from "@/components/animate-ui/icons/bell-off";
import { CheckCheck } from "@/components/animate-ui/icons/check-check";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";
import { Download } from "@/components/animate-ui/icons/download";
import { Radio } from "@/components/animate-ui/icons/radio";
import { RefreshCw } from "@/components/animate-ui/icons/refresh-cw";
import { Trash2 } from "@/components/animate-ui/icons/trash-2";
import { X } from "@/components/animate-ui/icons/x";
import { useEffect, useRef, useState } from "react";
import { ToastThumbnail } from "./ToastThumbnail";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { barButtonClass, Popover } from "@/components/Popover";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { getStreakDays, isClaimable, type Challenge } from "@/kick/unofficial/gamification";
import { useUi } from "@/app/ui";
import { useSession } from "@/features/auth/session";
import { clearNotifications, dismissToast, markAllRead, markRead, useNotifications, type AppNotification } from "./notifications";
import { RingingBell } from "./RingingBell";
import { useDailyReward } from "./useDailyReward";
import { useMyBoxes } from "@/features/supporters/boxTime";
import { RewardBox } from "@/features/supporters/RewardBox";
import { rarityColor } from "@/features/rewards/rarity";
import { t } from "@/i18n";

/** Gift with a progress ring around it; pulses green when the reward is ready to claim. */
export function DailyRewardButton() {
  const reward = useDailyReward();
  const user = useSession((s) => s.user);
  const streak = useQuery({
    queryKey: ["streak", user?.id],
    queryFn: () => getStreakDays(user?.id as number),
    enabled: user !== null,
    staleTime: 60_000,
  }).data;
  const [, navigate] = useLocation();
  const now = useNow();
  const { daily, events } = reward;
  const sideKick = useMyBoxes();
  const showSideKick = sideKick.earns || sideKick.waiting > 0;
  if (!daily && events.length === 0 && !showSideKick) return null;
  const waiting = reward.anyClaimable || sideKick.waiting > 0;
  const minutes = daily?.conditionType.includes("minutes") ?? false;
  const resetsIn = formatResetsIn(daily?.endsAt ?? null, now);
  const resetsShort = formatResetsShort(daily?.endsAt ?? null, now);
  const winner = reward.claimed ? (daily?.winner ?? null) : null;

  return (
    <Popover
      label={t("Daily reward")}
      className="w-[300px]"
      onOpenChange={(open) => open && reward.refresh()}
      trigger={(open) => (
        <span
          className={cn(barButtonClass(open), reward.claimed && !open && "text-fog")}
          title={
            reward.claimable
              ? t("Daily reward ready")
              : reward.anyClaimable
                ? t("An event box is ready to open.")
                : sideKick.waiting > 0
                  ? t("Your SideKick box is ready to open.")
                  : reward.claimed
                    ? t("Claimed · next one in {v1}", { v1: resetsIn ?? "a bit" })
                    : t("Daily reward")
          }
        >
          <svg viewBox="0 0 36 36" className="absolute inset-0" aria-hidden>
            {/* Progress runs clockwise around the button's edge from the top left. */}
            <rect
              x="1.25"
              y="1.25"
              width="33.5"
              height="33.5"
              rx="7.5"
              fill="none"
              stroke={reward.claimed ? "var(--color-seam-strong)" : reward.claimable ? "var(--color-signal)" : "var(--color-signal-dim)"}
              strokeWidth="2.5"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - reward.progress}
              className="transition-[stroke-dashoffset] duration-700"
            />
          </svg>
          <Gift className={cn("size-[17px]", waiting && "text-signal", reward.claimed && !waiting && "opacity-60")} />
          {reward.claimed && resetsShort && (
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-[5px] bg-raised px-1 py-px text-[0.5625rem] leading-none font-bold text-mist ring-2 ring-ink tabular">
              {resetsShort}
            </span>
          )}
          {waiting && (
            <span
              data-decor-anim
              className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-signal ring-2 ring-ink motion-safe:animate-[signal-pulse_1.6s_ease-in-out_infinite]"
            />
          )}
        </span>
      )}
    >
      {(close) => {
        const done = daily ? Math.min(daily.progress, daily.threshold) : 0;
        const left = daily ? Math.max(0, daily.threshold - daily.progress) : 0;
        return (
          <>
            {daily && (
              <div className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-2xs font-semibold tracking-wide text-fog uppercase">{t("Daily reward")}</p>
                  <button
                    type="button"
                    onClick={reward.refresh}
                    disabled={reward.refreshing}
                    aria-label={t("Refresh")}
                    title={t("Refresh")}
                    className="-m-1 rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper disabled:hover:bg-transparent"
                  >
                    <RefreshCw animateOnHover animateOnTap className={cn("size-3.5", reward.refreshing && "animate-spin")} />
                  </button>
                </div>

                <div className="mt-2 flex items-baseline gap-1.5 tabular">
                  {reward.claimed ? (
                    <span className="text-[1.375rem] leading-none font-bold text-paper">{t("Claimed")}</span>
                  ) : (
                    <>
                      <span className="text-[1.75rem] leading-none font-bold text-paper">{done}</span>
                      <span className="text-[0.8125rem] text-fog">
                        / {daily.threshold}
                        {minutes ? t(" min") : ""}
                      </span>
                    </>
                  )}
                  <span className="ml-auto text-xs text-mist">
                    {reward.claimed
                      ? t("Back tomorrow")
                      : reward.claimable
                        ? t("Ready to claim")
                        : minutes
                          ? t("{left} min to go", { left: left })
                          : `${Math.round(reward.progress * 100)}%`}
                  </span>
                </div>

                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-seam-strong">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-700", reward.claimed ? "bg-signal-dim" : "bg-signal")}
                    style={{ width: `${reward.progress * 100}%` }}
                  />
                </div>

                <div className="mt-3 flex items-center justify-between text-2xs text-fog">
                  <span>{minutes && !reward.claimed && !reward.claimable ? t("Counts while you watch any live stream") : daily.name}</span>
                  {resetsIn && (
                    <span className="tabular">
                      {t("Resets in")} {resetsIn}
                    </span>
                  )}
                </div>

                {winner && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      reward.replay();
                    }}
                    title={t("Open it again")}
                    className="group/won mt-3 flex w-full items-center gap-3 rounded-lg bg-raised/70 p-2 text-left ring-1 ring-white/[0.04] transition-colors hover:bg-hover"
                  >
                    {(winner.thumbnailUrl ?? winner.cardUrl) && (
                      <img
                        src={winner.thumbnailUrl ?? winner.cardUrl ?? ""}
                        alt=""
                        className="size-10 shrink-0 rounded-md object-contain"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-2xs text-fog">{t("Today you got")}</span>
                      <span className="block text-[0.8125rem] font-bold capitalize" style={{ color: rarityColor(winner.rarity) }}>
                        {winner.rarity}
                      </span>
                    </span>
                    <span className="text-2xs font-medium text-mist transition-colors group-hover/won:text-paper">{t("Open again")}</span>
                  </button>
                )}
                {Boolean(reward.claimError) && <p className="mt-2 text-2xs text-alert">{describeError(reward.claimError)}</p>}
                {reward.claimable && (
                  <button
                    type="button"
                    disabled={reward.claiming}
                    onClick={() => {
                      close();
                      reward.claim();
                    }}
                    className={`mt-3 h-9 w-full rounded-lg text-[0.8125rem] font-bold disabled:opacity-60 ${KEY_BASE} ${KEY_PRIMARY}`}
                  >
                    {reward.claiming ? t("Claiming…") : t("Claim reward")}
                  </button>
                )}
              </div>
            )}

            {showSideKick && <RewardBox onLeave={close} />}
            {events.length > 0 && (
              <div className={cn("space-y-3 px-4 pb-4", daily || showSideKick ? "border-t border-seam pt-3" : "pt-4")}>
                <p className="text-2xs font-semibold tracking-wide text-fog uppercase">{t("Event boxes")}</p>
                {events.map((event) => (
                  <EventBox
                    key={event.id}
                    event={event}
                    now={now}
                    claiming={reward.claiming}
                    onClaim={() => {
                      close();
                      reward.claimChallenge(event);
                    }}
                    onReplay={() => {
                      close();
                      reward.replayChallenge(event);
                    }}
                  />
                ))}
                {!daily && Boolean(reward.claimError) && <p className="text-2xs text-alert">{describeError(reward.claimError)}</p>}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-seam px-4 py-2.5">
              {streak !== undefined ? (
                <span className="flex items-center gap-1.5 text-xs text-mist">
                  <Flame className={cn("size-3.5", streak > 0 ? "fill-amber/30 text-amber" : "text-fog")} />
                  {streak > 0 ? (
                    <>
                      <span className="font-semibold text-paper tabular">{streak}</span> {t("day streak")}
                    </>
                  ) : (
                    t("No streak yet")
                  )}
                </span>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => {
                  close();
                  navigate("/collectibles");
                }}
                className="flex items-center gap-0.5 text-xs font-medium text-mist transition-colors hover:text-paper"
              >
                {t("Collectibles")}
                <ChevronRight animateOnHover animateOnTap className="size-3.5" />
              </button>
            </div>
          </>
        );
      }}
    </Popover>
  );
}

/** The bell: unread count, and the list of recent notifications. Opening it marks them read on close; a new one rings it. */
export function NotificationBell() {
  const items = useNotifications((s) => s.items);
  const unread = items.filter((n) => !n.read).length;
  const [ringing, setRinging] = useState(false);
  const newest = items[0];
  const seen = useRef(newest?.id);
  useEffect(() => {
    if (newest?.id === seen.current) return;
    seen.current = newest?.id;
    // Only one that just arrived rings: the saved ones loading at the start, or a list being cleared, do not.
    if (!newest || newest.read || Date.now() - newest.at > 5000) return;
    setRinging(true);
  }, [newest?.id]);
  return (
    <Popover
      label={t("Notifications")}
      className="w-[380px]"
      onOpenChange={(open) => !open && markAllRead()}
      trigger={(open) => (
        <span className={barButtonClass(open)} title={t("Notifications")}>
          {/* A new notification turns the bell into the ringing one, which shakes as it appears. */}
          {ringing ? <RingingBell onDone={() => setRinging(false)} /> : <Bell animateOnHover animateOnTap className="size-[17px]" />}
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-[5px] bg-signal px-1 text-[0.625rem] font-bold text-signal-ink tabular ring-2 ring-ink">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </span>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center gap-2 border-b border-seam px-4 py-3">
            <p className="flex-1 text-[0.8125rem] font-semibold text-paper">{t("Notifications")}</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                title={t("Mark all as read")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <CheckCheck animateOnHover animateOnTap className="size-4" />
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearNotifications}
                title={t("Clear all")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-alert"
              >
                <Trash2 animateOnHover animateOnTap className="size-4" />
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <BellOff animateOnHover animateOnTap className="size-6 text-fog" />
              <p className="text-[0.8125rem] font-medium text-mist">{t("No notifications yet")}</p>
              <p className="text-2xs text-fog">{t("You'll see here when channels you follow go live.")}</p>
            </div>
          ) : (
            <ul className="max-h-[440px] overflow-y-auto py-1">
              {items.map((n) => (
                <li key={n.id}>
                  <NotificationRow notification={n} onOpen={close} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Popover>
  );
}

function NotificationIcon({ notification, size }: { notification: AppNotification; size: number }) {
  if (notification.imageUrl)
    return (
      <Avatar
        src={notification.imageUrl}
        name={notification.title}
        size={size}
        live={notification.kind === "live" || notification.kind === "test"}
      />
    );
  const Icon = notification.kind === "reward" ? Gift : notification.kind === "update" ? Download : Radio;
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal"
      style={{ width: size, height: size }}
    >
      <Icon className="size-[45%]" />
    </span>
  );
}

function NotificationRow({ notification, onOpen }: { notification: AppNotification; onOpen(): void }) {
  const [, navigate] = useLocation();
  const now = useNow();
  return (
    <button
      type="button"
      onClick={() => {
        markRead(notification.id);
        if (notification.href) {
          onOpen();
          navigate(notification.href);
        }
      }}
      className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover"
    >
      <NotificationIcon notification={notification} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8125rem] font-semibold text-paper">{notification.title}</span>
        <span className="line-clamp-2 text-xs text-fog">{notification.body}</span>
        <span className="mt-0.5 block text-[0.625rem] text-fog">{formatAgo(notification.at, now)}</span>
      </span>
      {!notification.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-signal" aria-label={t("Unread")} />}
    </button>
  );
}

/** In-app toasts under the top bar: the newest notifications, for a few seconds. */
export function NotificationToasts() {
  const toasts = useNotifications((s) => s.toasts);
  const items = useNotifications((s) => s.items);
  const shown = toasts.map((id) => items.find((n) => n.id === id)).filter((n): n is AppNotification => n !== undefined);
  if (shown.length === 0) return null;
  return createPortal(
    <div className="pointer-events-none fixed top-16 right-4 z-[60] flex w-[300px] flex-col gap-2 [[data-bp]_&]:top-24 [[data-bp]_&]:right-10 [[data-bp]_&]:w-[27rem] [[data-bp]_&]:gap-3">
      {shown.map((n) => (
        <Toast key={n.id} notification={n} />
      ))}
    </div>,
    document.body,
  );
}

/** Compact: small thumbnail (or avatar), who and what; the whole card opens the stream. */
function Toast({ notification }: { notification: AppNotification }) {
  const [, navigate] = useLocation();
  // In Big Picture a toast is a large card of frosted glass, read from across a room.
  const bigPicture = useUi((s) => s.bigPicture);
  const open = () => {
    markRead(notification.id);
    dismissToast(notification.id);
    if (notification.href) navigate(notification.href);
  };
  return (
    <div
      role="status"
      className={cn(
        "group pointer-events-auto relative flex items-center gap-2.5 overflow-hidden rounded-xl border border-seam-strong bg-graphite p-2 pr-7 shadow-[var(--shadow-pop)] motion-safe:animate-[toast-in_220ms_var(--ease-out-quick)]",
        "[[data-bp]_&]:gap-4 [[data-bp]_&]:rounded-3xl [[data-bp]_&]:border-0 [[data-bp]_&]:bg-graphite/80 [[data-bp]_&]:p-3.5 [[data-bp]_&]:pr-14 [[data-bp]_&]:backdrop-blur-2xl",
        "[[data-bp]_&]:shadow-[0_30px_70px_-20px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(255_255_255/0.08)]",
      )}
    >
      <button type="button" onClick={open} className="flex min-w-0 flex-1 items-center gap-2.5 text-left [[data-bp]_&]:gap-4">
        {notification.thumbnailUrl ? (
          <ToastThumbnail notification={notification} />
        ) : (
          <NotificationIcon notification={notification} size={bigPicture ? 56 : 32} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 [[data-bp]_&]:gap-2.5">
            {notification.thumbnailUrl && notification.imageUrl && (
              <Avatar src={notification.imageUrl} name={notification.title} size={bigPicture ? 28 : 16} />
            )}
            <span className="truncate text-xs font-semibold text-paper group-hover:text-signal [[data-bp]_&]:text-xl [[data-bp]_&]:font-bold">
              {notification.title}
            </span>
          </span>
          <span className="mt-0.5 line-clamp-1 text-2xs text-fog [[data-bp]_&]:mt-1 [[data-bp]_&]:line-clamp-2 [[data-bp]_&]:text-base [[data-bp]_&]:text-mist">
            {notification.body}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => dismissToast(notification.id)}
        aria-label={t("Dismiss")}
        className="absolute top-1.5 right-1.5 rounded-md p-0.5 text-fog transition-colors hover:bg-hover hover:text-paper [[data-bp]_&]:top-3 [[data-bp]_&]:right-3 [[data-bp]_&]:rounded-lg [[data-bp]_&]:p-1.5"
      >
        <X animateOnHover animateOnTap className="size-3.5 [[data-bp]_&]:size-5" />
      </button>
    </div>
  );
}

/** One event box in the reward popover: its progress, then Claim when ready, or what it gave once claimed. */
function EventBox({
  event,
  now,
  claiming,
  onClaim,
  onReplay,
}: {
  event: Challenge;
  now: number;
  claiming: boolean;
  onClaim: () => void;
  onReplay: () => void;
}) {
  const ready = isClaimable(event);
  const claimed = /claimed/i.test(event.status);
  const minutes = event.conditionType.includes("minutes");
  const progress = claimed ? 1 : event.threshold > 0 ? Math.min(1, event.progress / event.threshold) : 0;
  const endsIn = formatResetsIn(event.endsAt, now);
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-paper">{event.name}</span>
        <span className="shrink-0 text-2xs text-mist tabular">
          {claimed
            ? t("Claimed")
            : ready
              ? t("Ready to claim")
              : minutes
                ? t("{v1} / {threshold} min", { v1: Math.min(event.progress, event.threshold), threshold: event.threshold })
                : `${Math.round(progress * 100)}%`}
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-seam-strong">
        <div className={cn("h-full rounded-full", claimed ? "bg-signal-dim" : "bg-signal")} style={{ width: `${progress * 100}%` }} />
      </div>
      {endsIn && (
        <p className="mt-1 text-2xs text-fog tabular">
          {claimed ? t("Next one in {v1}", { v1: endsIn }) : t("Ends in {v1}", { v1: endsIn })}
        </p>
      )}
      {ready && (
        <button
          type="button"
          disabled={claiming}
          onClick={onClaim}
          className={`mt-2 h-8 w-full rounded-lg text-xs font-bold disabled:opacity-60 ${KEY_BASE} ${KEY_PRIMARY}`}
        >
          {claiming ? t("Claiming…") : t("Open the box")}
        </button>
      )}
      {claimed && event.winner && (
        <button
          type="button"
          onClick={onReplay}
          className="mt-2 flex w-full items-center gap-2 rounded-lg bg-raised/70 p-1.5 text-left ring-1 ring-white/[0.04] transition-colors hover:bg-hover"
        >
          {(event.winner.thumbnailUrl ?? event.winner.cardUrl) && (
            <img src={event.winner.thumbnailUrl ?? event.winner.cardUrl ?? ""} alt="" className="size-8 shrink-0 rounded object-contain" />
          )}
          <span className="flex-1 text-xs font-bold capitalize" style={{ color: rarityColor(event.winner.rarity) }}>
            {event.winner.rarity}
          </span>
          <span className="text-2xs font-medium text-mist">{t("Open again")}</span>
        </button>
      )}
    </div>
  );
}

/** "3h 12m" until the daily challenge window closes, or null without one. */
function formatResetsIn(endsAt: string | null, now: number): string | null {
  if (!endsAt) return null;
  const ms = Date.parse(endsAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? t("{hours}h {v2}m", { hours: hours, v2: minutes % 60 }) : `${minutes}m`;
}

/** "3h" or "45m" until the next daily reward, for the badge on the button. */
function formatResetsShort(endsAt: string | null, now: number): string | null {
  if (!endsAt) return null;
  const ms = Date.parse(endsAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minutes = Math.ceil(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`;
}
