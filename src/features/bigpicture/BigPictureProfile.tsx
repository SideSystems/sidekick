import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { Crown, Flame, Gem, Gift, Heart, LayoutDashboard, LogOut, RefreshCw, Settings, Sparkles, Tv, X } from "lucide-react";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { call } from "@/lib/ipc";
import { getMyLevel, getStreakDays } from "@/kick/unofficial/gamification";
import type { KickUser } from "@/kick/types";
import { LevelAvatar, levelPercent } from "@/app/AccountMenu";
import { openSettings } from "@/app/ui";
import { signIn, signOut } from "@/features/auth/session";
import { useKickSessionPossible, useKickSession } from "@/features/auth/kickSession";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { useOwnSlug } from "@/features/channel/useOwnSlug";
import { useKicksBalance } from "@/features/chat/useKicksBalance";
import { useLibrary } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { t } from "@/i18n";

const DASHBOARD_URL = "https://dashboard.kick.com";
const STREAK_STEPS = 5;

const TILE = "flex items-center gap-5 rounded-3xl bg-graphite p-5 text-left ring-1 ring-white/[0.06] hover:bg-raised";

/**
 * Your profile in Big Picture: what the regular account menu shows (your channel card with level and followers, the streak, how many
 * channels you follow and how many are live) and its ways on, as big tiles for the arrow keys.
 */
export function BigPictureProfile({ user, onClose, onRewards }: { user: KickUser; onClose(): void; onRewards(): void }) {
  const [, navigate] = useLocation();
  const { slug } = useOwnSlug(user.name);
  const channel = useWebChannel(slug).data;
  const about = channel?.about;
  const followCount = useLibrary((s) => s.follows.length);
  const liveCount = useLiveFollows().snapshot.streams.size;
  const kickSession = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const level = useQuery({ queryKey: ["my-level"], queryFn: getMyLevel, enabled: kickSession === "connected", staleTime: 60_000 }).data;
  const streak = useQuery({ queryKey: ["streak", user.id], queryFn: () => getStreakDays(user.id), staleTime: 60_000 }).data;
  const days = streak ?? 0;
  const balance = useKicksBalance();
  const filled = days === 0 ? 0 : ((days - 1) % STREAK_STEPS) + 1;

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-graphite ring-1 ring-white/[0.06]">
        <div className="relative h-44">
          {about?.bannerUrl ? (
            <img src={about.bannerUrl} alt="" draggable={false} className="size-full object-cover opacity-70" />
          ) : (
            <div className="account-banner size-full" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-graphite via-graphite/30 to-transparent" />
          <div className="absolute top-4 left-5 flex items-center gap-2">
            {channel?.live && (
              <span className="rounded-md bg-signal px-2.5 py-0.5 text-sm font-bold tracking-wide text-signal-ink uppercase">
                {t("Live")}
              </span>
            )}
            {level && (
              <span className="rounded-md bg-black/75 px-2.5 py-0.5 text-base font-semibold text-paper backdrop-blur-sm">
                <span className="text-signal tabular">{levelPercent(level)}%</span> {t("to Lvl")} {level.level + 1}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            title={t("Close (Esc)")}
            className={cn(
              "absolute top-4 right-4 flex size-12 items-center justify-center rounded-xl text-mist hover:text-paper",
              KEY_BASE,
              KEY_NEUTRAL,
            )}
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="-mt-14 flex items-end gap-6 px-8 pb-7">
          <div style={{ zoom: 1.7 }} className="shrink-0 pb-2 pl-3">
            <LevelAvatar user={user} level={level ?? null} live={channel?.live ?? false} />
          </div>
          <div className="min-w-0 flex-1 pb-1">
            <h1 className="flex items-center gap-2 font-display text-4xl font-bold tracking-[-0.03em] text-paper">
              <span className="truncate">{user.name}</span>
              {about?.verified && <BadgeCheck className="size-7 shrink-0 text-signal" aria-label={t("Verified")} />}
            </h1>
            <p className="mt-1 text-lg text-fog">
              {about?.followers != null ? (
                <>
                  <span className="font-mono text-mist tabular">{formatViewers(about.followers)}</span> {t("followers")}
                </>
              ) : (
                `kick.com/${slug}`
              )}
            </p>
          </div>
          <button
            type="button"
            data-bp-land
            onClick={() => go(`/c/${slug}`)}
            className={cn("flex h-14 shrink-0 items-center gap-3 rounded-xl px-8 text-lg font-bold", KEY_BASE, KEY_PRIMARY)}
          >
            <Tv className="size-5" />
            {t("View your channel")}
          </button>
        </div>
      </section>

      {/* Without the in-app sign-in (Linux with no browser) there is no kick.com session to reconnect (Settings → Account says why). */}
      {kickSessionPossible && kickSession === "disconnected" && (
        <div className="flex items-center gap-5 rounded-3xl border border-amber/25 bg-amber/[0.07] px-6 py-4">
          <span className="min-w-0 flex-1 text-lg leading-snug text-amber">{t("Follow sync is off, the kick.com session expired.")}</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              void signIn();
            }}
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-amber/15 px-6 text-base font-semibold text-amber hover:bg-amber/25"
          >
            <RefreshCw className="size-5" />
            {t("Reconnect")}
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4 p-1">
        <button type="button" onClick={onRewards} className={TILE}>
          <Flame className={cn("size-10 shrink-0", days > 0 ? "fill-amber/30 text-amber" : "text-fog")} />
          <span className="min-w-0 flex-1">
            <span className="block font-display text-2xl font-bold tracking-[-0.02em] text-paper">
              {days > 0 ? t("{days}-day streak", { days: days }) : t("No streak yet")}
            </span>
            <span className="mt-2 flex gap-1.5" aria-hidden>
              {Array.from({ length: STREAK_STEPS }, (_, i) => (
                <span key={i} className={cn("h-3.5 w-3 -skew-x-[20deg] rounded-[2px]", i < filled ? "bg-signal" : "bg-seam-strong")} />
              ))}
            </span>
          </span>
        </button>
        <button type="button" onClick={() => go("/following")} className={TILE}>
          <span className="font-mono text-4xl font-semibold text-paper tabular">{followCount}</span>
          <span className="text-lg text-fog">{t("Following")}</span>
        </button>
        <button type="button" onClick={() => go("/following")} className={TILE}>
          <span
            className={cn("flex items-center gap-2 font-mono text-4xl font-semibold tabular", liveCount > 0 ? "text-signal" : "text-paper")}
          >
            {liveCount > 0 && <span className="size-3 rounded-full bg-signal motion-safe:animate-[signal-pulse_2s_ease-in-out_infinite]" />}
            {liveCount}
          </span>
          <span className="text-lg text-fog">{t("Live now")}</span>
        </button>
      </div>

      {balance !== undefined && (
        // Your KICKs and the way to get more: kick.com opens signed in, in an app window, where its KICKs button tops up.
        <section className="flex items-center gap-6 rounded-3xl bg-graphite p-6 ring-1 ring-white/[0.06]">
          <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-signal-soft text-signal">
            <Gem className="size-8" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg text-fog">{t("Your KICKs")}</p>
            <p className="font-display text-4xl font-bold tracking-[-0.02em] text-paper tabular">{balance.toLocaleString()}</p>
          </div>
          <button
            type="button"
            onClick={() => void call("open_kick_topup").catch(() => openExternal("https://kick.com/"))}
            className={cn("flex h-14 shrink-0 items-center gap-3 rounded-xl px-8 text-lg font-bold", KEY_BASE, KEY_PRIMARY)}
          >
            <Gem className="size-5" />
            {t("Top up")}
          </button>
        </section>
      )}

      <nav aria-label={t("Account")} className="grid grid-cols-2 gap-3 p-1">
        <Item icon={<LayoutDashboard />} label={t("Creator dashboard")} onClick={() => void openExternal(DASHBOARD_URL)} />
        <Item icon={<Gift />} label={t("Drops")} href="/drops" onGo={onClose} />
        <Item icon={<Crown />} label={t("Subscriptions")} href="/subscriptions" onGo={onClose} />
        <Item icon={<Sparkles />} label={t("Collectibles")} href="/collectibles" onGo={onClose} />
        <Item icon={<Heart />} label={t("Following")} href="/following" onGo={onClose} />
        <Item
          icon={<Settings />}
          label={t("Settings")}
          onClick={() => {
            onClose();
            openSettings();
          }}
        />
        <Item
          icon={<LogOut />}
          label={t("Sign out")}
          danger
          onClick={() => {
            onClose();
            void signOut();
          }}
        />
      </nav>
    </>
  );
}

function Item({
  icon,
  label,
  href,
  onGo,
  onClick,
  danger = false,
}: {
  icon: ReactNode;
  label: string;
  href?: string;
  onGo?(): void;
  onClick?(): void;
  danger?: boolean;
}) {
  const className = cn(
    "flex h-16 items-center gap-4 rounded-2xl bg-graphite px-6 text-xl font-semibold ring-1 ring-white/[0.06] [&>svg]:size-6 [&>svg]:shrink-0",
    danger ? "text-mist hover:bg-alert/10 hover:text-alert" : "text-mist hover:bg-raised hover:text-paper",
  );
  return href ? (
    <Link href={href} onClick={onGo} className={className}>
      {icon}
      {t(label)}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {icon}
      {t(label)}
    </button>
  );
}
