import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BellOff, CheckCheck, Crown, Flame, Gift, Sparkles, Trash2, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatAgo } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { getStreakDays, isClaimable } from "@/kick/unofficial/gamification";
import { openSettings } from "@/app/ui";
import { useSession } from "@/features/auth/session";
import { BigPictureProfile } from "./BigPictureProfile";
import { clearNotifications, markAllRead, markRead, useNotifications, type AppNotification } from "@/features/notifications/notifications";
import { useDailyReward } from "@/features/notifications/useDailyReward";
import { rarityColor } from "@/features/rewards/rarity";
import { t } from "@/i18n";

export type HubKind = "rewards" | "notifications" | "profile";

const STREAK_STEPS = 5;
const ROUND = cn("flex size-12 shrink-0 items-center justify-center rounded-xl text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL);

/**
 * Rewards and notifications in Big Picture: the bell and the gift of the regular top bar, as full dialogs you work with the arrow keys.
 * Rewards: the daily reward with a big Claim button, the streak, and the way to Drops, Subscriptions and Collectibles.
 */
export function BigPictureHub({ kind, onClose, onOpen }: { kind: HubKind; onClose(): void; onOpen(kind: HubKind): void }) {
  const user = useSession((s) => s.user);
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={kind === "rewards" ? t("Rewards") : kind === "notifications" ? t("Notifications") : t("Profile")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/90 p-10 backdrop-blur-2xl motion-safe:animate-[fade-in_150ms_var(--ease-out-quick)]"
    >
      <div className="flex max-h-full w-[min(56rem,100%)] flex-col gap-6 overflow-y-auto px-2 py-2 [scrollbar-width:none]">
        {kind === "rewards" ? (
          <Rewards onClose={onClose} />
        ) : kind === "notifications" ? (
          <Notifications onClose={onClose} />
        ) : user ? (
          <BigPictureProfile user={user} onClose={onClose} onRewards={() => onOpen("rewards")} />
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function Title({ children, onClose, aside }: { children: ReactNode; onClose(): void; aside?: ReactNode }) {
  return (
    <header className="flex items-center gap-4 px-1">
      <h1 className="flex-1 font-display text-4xl font-bold tracking-[-0.03em] text-paper">{children}</h1>
      {aside}
      <button type="button" onClick={onClose} aria-label={t("Close")} title={t("Close (Esc)")} className={ROUND}>
        <X className="size-5" />
      </button>
    </header>
  );
}

function Rewards({ onClose }: { onClose(): void }) {
  const reward = useDailyReward();
  const user = useSession((s) => s.user);
  const streak = useQuery({
    queryKey: ["streak", user?.id],
    queryFn: () => getStreakDays(user?.id as number),
    enabled: user !== null,
    staleTime: 60_000,
  }).data;
  const { daily } = reward;
  const winner = reward.claimed ? (daily?.winner ?? null) : null;
  const days = streak ?? 0;
  const filled = days === 0 ? 0 : ((days - 1) % STREAK_STEPS) + 1;
  const watchTime = daily?.conditionType.includes("minutes");
  const percent = reward.claimed ? 100 : daily && daily.threshold > 0 ? Math.min(100, (daily.progress / daily.threshold) * 100) : 0;

  // Fresh numbers when it opens, as the regular popover does.
  const { refresh } = reward;
  useEffect(() => refresh(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Title onClose={onClose}>{t("Rewards")}</Title>

      {!user ? (
        <div className="flex flex-col items-start gap-4 rounded-3xl bg-graphite p-8 ring-1 ring-white/[0.06]">
          <p className="text-xl text-mist">{t("Sign in with Kick to see your daily reward and streak.")}</p>
          <button
            type="button"
            data-bp-land
            onClick={() => {
              onClose();
              openSettings("account");
            }}
            className={cn("h-14 rounded-xl px-8 text-lg font-bold", KEY_BASE, KEY_PRIMARY)}
          >
            {t("Sign in")}
          </button>
        </div>
      ) : (
        <section className="flex flex-col gap-6 rounded-3xl bg-graphite p-8 ring-1 ring-white/[0.06]">
          <div className="flex items-center gap-5">
            <Flame className={cn("size-12 shrink-0", days > 0 ? "fill-amber/30 text-amber" : "text-fog")} />
            <div className="min-w-0 flex-1">
              <p className="font-display text-3xl font-bold tracking-[-0.02em] text-paper">
                {days > 0 ? t("{days}-day streak", { days: days }) : t("No streak yet")}
              </p>
              <p className="text-lg text-fog">{t("The daily reward keeps it going")}</p>
            </div>
            <div className="flex gap-2" aria-hidden>
              {Array.from({ length: STREAK_STEPS }, (_, i) => (
                <span key={i} className={cn("h-6 w-5 -skew-x-[20deg] rounded-[3px]", i < filled ? "bg-signal" : "bg-seam-strong")} />
              ))}
            </div>
          </div>

          {daily ? (
            <div className="flex items-center gap-6">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-4 text-lg">
                  <span className="font-semibold text-paper">{daily.name}</span>
                  <span className="text-mist tabular">
                    {reward.claimed
                      ? t("Claimed today")
                      : watchTime
                        ? t("{v1} / {threshold} min", { v1: Math.min(daily.progress, daily.threshold), threshold: daily.threshold })
                        : `${Math.min(daily.progress, daily.threshold)} / ${daily.threshold}`}
                  </span>
                </div>
                <div className="mt-3 h-3 overflow-hidden rounded-full bg-seam-strong">
                  <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${percent}%` }} />
                </div>
                {Boolean(reward.claimError) && <p className="mt-2 text-base text-alert">{describeError(reward.claimError)}</p>}
              </div>
              {reward.claimable && (
                <button
                  type="button"
                  data-bp-land
                  disabled={reward.claiming}
                  onClick={reward.claim}
                  className={cn("h-14 shrink-0 rounded-xl px-9 text-lg font-bold disabled:opacity-60", KEY_BASE, KEY_PRIMARY)}
                >
                  {reward.claiming ? t("Claiming…") : t("Claim")}
                </button>
              )}
              {reward.claimed && (
                <button
                  type="button"
                  onClick={reward.replay}
                  className={cn("h-14 shrink-0 rounded-xl px-7 text-lg font-semibold text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL)}
                >
                  {t("Show the prize")}
                </button>
              )}
            </div>
          ) : (
            <p className="text-lg text-fog">{t("No daily reward is running right now.")}</p>
          )}

          {reward.claimed && winner && (
            // What today's claim gave, right here, in the colour of its rarity.
            <div
              className="flex items-center gap-6 rounded-2xl bg-raised/70 p-4 ring-1 ring-white/[0.06]"
              style={{ backgroundImage: `linear-gradient(90deg, ${rarityColor(winner.rarity)}26, transparent 70%)` }}
            >
              {(winner.cardUrl ?? winner.thumbnailUrl) && (
                <img
                  src={winner.cardUrl ?? winner.thumbnailUrl ?? ""}
                  alt=""
                  draggable={false}
                  className="h-40 w-auto shrink-0 rounded-xl object-contain"
                  style={{ filter: `drop-shadow(0 12px 28px ${rarityColor(winner.rarity)}66)` }}
                />
              )}
              <div className="min-w-0">
                <p className="text-lg text-fog">{t("Today you got")}</p>
                <p className="font-display text-4xl font-bold tracking-[-0.02em] capitalize" style={{ color: rarityColor(winner.rarity) }}>
                  {winner.rarity}
                </p>
                <p className="mt-1 text-lg text-mist">{t("A collectible for your collection. Back tomorrow for the next one.")}</p>
              </div>
            </div>
          )}
        </section>
      )}

      {user && reward.events.length > 0 && (
        // Event boxes beside the daily one (GTA VI every 3 h, Halloween, …).
        <section className="flex flex-col gap-5 rounded-3xl bg-graphite p-8 ring-1 ring-white/[0.06]">
          <p className="text-lg font-semibold tracking-wide text-fog uppercase">{t("Event boxes")}</p>
          {reward.events.map((event) => {
            const ready = isClaimable(event);
            const claimed = /claimed/i.test(event.status);
            const eventPercent = claimed ? 100 : event.threshold > 0 ? Math.min(100, (event.progress / event.threshold) * 100) : 0;
            return (
              <div key={event.id} className="flex items-center gap-6">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-4 text-lg">
                    <span className="truncate font-semibold text-paper">{event.name}</span>
                    <span className="shrink-0 text-mist tabular">
                      {claimed
                        ? t("Claimed")
                        : event.conditionType.includes("minutes")
                          ? t("{v1} / {threshold} min", { v1: Math.min(event.progress, event.threshold), threshold: event.threshold })
                          : `${Math.round(eventPercent)}%`}
                    </span>
                  </div>
                  <div className="mt-3 h-3 overflow-hidden rounded-full bg-seam-strong">
                    <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${eventPercent}%` }} />
                  </div>
                </div>
                {ready && (
                  <button
                    type="button"
                    disabled={reward.claiming}
                    onClick={() => reward.claimChallenge(event)}
                    className={cn("h-14 shrink-0 rounded-xl px-9 text-lg font-bold disabled:opacity-60", KEY_BASE, KEY_PRIMARY)}
                  >
                    {reward.claiming ? t("Claiming…") : t("Claim")}
                  </button>
                )}
                {claimed && event.winner && (
                  <button
                    type="button"
                    onClick={() => reward.replayChallenge(event)}
                    className={cn("h-14 shrink-0 rounded-xl px-7 text-lg font-semibold text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL)}
                  >
                    {t("Show the prize")}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}

      <nav aria-label={t("More rewards")} className="grid grid-cols-3 gap-4 p-1">
        <HubLink href="/drops" icon={<Gift className="size-8" />} label={t("Drops")} hint={t("Watch to earn")} onGo={onClose} />
        <HubLink
          href="/subscriptions"
          icon={<Crown className="size-8" />}
          label={t("Subscriptions")}
          hint={t("Your subs")}
          onGo={onClose}
        />
        <HubLink
          href="/collectibles"
          icon={<Sparkles className="size-8" />}
          label={t("Collectibles")}
          hint={t("Badges and cases")}
          onGo={onClose}
        />
      </nav>
    </>
  );
}

function HubLink({ href, icon, label, hint, onGo }: { href: string; icon: ReactNode; label: string; hint: string; onGo(): void }) {
  return (
    <Link
      href={href}
      onClick={onGo}
      className="flex flex-col gap-3 rounded-3xl bg-graphite p-6 text-signal ring-1 ring-white/[0.06] hover:bg-raised"
    >
      {icon}
      <span>
        <span className="block font-display text-2xl font-bold tracking-[-0.02em] text-paper">{t(label)}</span>
        <span className="text-base text-fog">{t(hint)}</span>
      </span>
    </Link>
  );
}

function Notifications({ onClose }: { onClose(): void }) {
  const items = useNotifications((s) => s.items);
  const unread = items.filter((n) => !n.read).length;
  // Opening it is reading it, as with the bell.
  useEffect(() => () => markAllRead(), []);
  return (
    <>
      <Title
        onClose={onClose}
        aside={
          items.length > 0 && (
            <>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  aria-label={t("Mark all as read")}
                  title={t("Mark all as read")}
                  data-bp-round
                  className={ROUND}
                >
                  <CheckCheck className="size-5" />
                </button>
              )}
              <button type="button" onClick={clearNotifications} aria-label={t("Clear all")} title={t("Clear all")} className={ROUND}>
                <Trash2 className="size-5" />
              </button>
            </>
          )
        }
      >
        {t("Notifications")}
      </Title>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-graphite px-8 py-16 text-center ring-1 ring-white/[0.06]">
          <BellOff className="size-10 text-fog" />
          <p className="text-2xl font-semibold text-mist">{t("No notifications yet")}</p>
          <p className="text-lg text-fog">{t("You will see here when channels you follow go live.")}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3 p-1">
          {items.map((n) => (
            <li key={n.id}>
              <Row notification={n} onOpen={onClose} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Row({ notification, onOpen }: { notification: AppNotification; onOpen(): void }) {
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
      className="flex w-full items-center gap-5 rounded-3xl bg-graphite p-5 text-left ring-1 ring-white/[0.06] hover:bg-raised"
    >
      {notification.imageUrl ? (
        <Avatar
          src={notification.imageUrl}
          name={notification.title}
          size={64}
          live={notification.kind === "live" || notification.kind === "test"}
        />
      ) : (
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal">
          <Gift className="size-7" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xl font-semibold text-paper">{notification.title}</span>
        <span className="line-clamp-2 text-lg text-mist">{notification.body}</span>
        <span className="mt-1 block text-base text-fog">{formatAgo(notification.at, now)}</span>
      </span>
      {!notification.read && <span className="size-3 shrink-0 rounded-full bg-signal" aria-label={t("Unread")} />}
    </button>
  );
}
