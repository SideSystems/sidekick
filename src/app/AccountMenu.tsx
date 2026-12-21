import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Crown, Flame, Gift, Languages, MessagesSquare, PartyPopper, Tv } from "lucide-react";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { ChevronDown } from "@/components/animate-ui/icons/chevron-down";
import { Heart } from "@/components/animate-ui/icons/heart";
import { LayoutDashboard } from "@/components/animate-ui/icons/layout-dashboard";
import { LogOut } from "@/components/animate-ui/icons/log-out";
import { RefreshCw } from "@/components/animate-ui/icons/refresh-cw";
import { Settings } from "@/components/animate-ui/icons/settings";
import { SquareArrowOutUpRight } from "@/components/animate-ui/icons/square-arrow-out-up-right";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { claimWithReveal } from "@/features/rewards/revealStore";
import {
  getChallenges,
  getMyLevel,
  getStreakDays,
  isClaimable,
  isDailyReward,
  type Challenge,
  type UserLevel,
} from "@/kick/unofficial/gamification";
import { describeError } from "@/kick/errors";
import { Avatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { openSideChat } from "@/features/sidechat/sidechat";
import { SocialIcon } from "@/components/SocialIcon";
import { cancelTwitchSignIn, signOutTwitch, startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { signIn, signOut } from "@/features/auth/session";
import { useKickSessionPossible, useKickSession } from "@/features/auth/kickSession";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { useOwnSlug } from "@/features/channel/useOwnSlug";
import { useLibrary } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import type { KickUser } from "@/kick/types";
import { PartnerBadge } from "@/features/partners/PartnerBadge";
import { useIsPartner } from "@/features/partners/partners";
import { LANGUAGES } from "@/i18n";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { openSettings } from "./ui";
import { t } from "@/i18n";

/**
 * The signed-in account at the foot of the sidebar and its menu, modelled on kick.com's profile menu. The menu opens beside
 * the sidebar, its bottom level with the account; fixed, because the sidebar clips what overflows it.
 */
export function AccountMenu({ user, expanded }: { user: KickUser; expanded: boolean }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const panelHostRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelHostRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        rootRef.current?.querySelector<HTMLButtonElement>("[data-account-trigger]")?.focus();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-account-trigger
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={t("Account")}
        title={expanded ? undefined : user.name}
        data-tip-side="right"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor({ left: rect.right + 10, bottom: window.innerHeight - rect.bottom });
          setOpen((o) => !o);
        }}
        className={cn(
          "flex h-10 items-center gap-2.5 overflow-hidden rounded-lg px-[6px] text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-150",
          expanded ? "w-full" : "w-10",
          open ? "bg-raised text-paper" : "text-mist hover:bg-hover hover:text-paper",
        )}
      >
        <Avatar src={user.avatarUrl} name={user.name} size={28} className="shrink-0 rounded-md" />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-left transition-opacity duration-150",
            expanded ? "opacity-100 delay-100" : "opacity-0",
          )}
        >
          {user.name}
        </span>
        <ChevronDown
          animateOnHover
          animateOnTap
          className={cn("size-3.5 shrink-0 text-fog transition-transform duration-150", open ? "rotate-90" : "-rotate-90")}
        />
      </button>
      {/* In <body>: inside the rail it would be confined to the rail's stacking context while the rail is cut around the
          native player's video (videoHole.ts), and fall under the title bar. */}
      {open &&
        createPortal(
          <div ref={panelHostRef} className="contents">
            <MenuPanel id={menuId} user={user} style={anchor} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </div>
  );
}

function MenuPanel({ id, user, style, onClose }: { id: string; user: KickUser; style: CSSProperties; onClose(): void }) {
  const [, navigate] = useLocation();
  const panelRef = useRef<HTMLDivElement>(null);
  const { slug } = useOwnSlug(user.name);
  const partner = useIsPartner(slug);
  const channel = useWebChannel(slug).data;
  const about = channel?.about;
  const followCount = useLibrary((s) => s.follows.length);
  const liveCount = useLiveFollows().snapshot.streams.size;
  const kickSession = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const level = useQuery({
    queryKey: ["my-level"],
    queryFn: getMyLevel,
    enabled: kickSession === "connected",
    staleTime: 60_000,
  }).data;
  const streak = useQuery({ queryKey: ["streak", user.id], queryFn: () => getStreakDays(user.id), staleTime: 60_000 }).data;
  const daily = useQuery({
    queryKey: ["challenges"],
    queryFn: getChallenges,
    enabled: kickSession === "connected",
    staleTime: 60_000,
  }).data?.find(isDailyReward);
  const queryClient = useQueryClient();
  const claim = useMutation({ mutationFn: (challenge: Challenge) => claimWithReveal(queryClient, challenge) });

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  // Arrow keys move between items, like a native menu.
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : event.key === "ArrowDown"
            ? (index + 1) % items.length
            : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={panelRef}
      id={id}
      role="menu"
      aria-label={t("Account")}
      onKeyDown={onKeyDown}
      style={style}
      className="fixed z-50 max-h-[calc(100vh-16px)] w-[300px] origin-bottom-left overflow-y-auto rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
    >
      {/* Profile card: own channel banner, or a pixel field in Kick green. */}
      <div className="p-2 pb-0">
        <div className="overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.04]">
          <div className="relative h-[72px]">
            {about?.bannerUrl ? (
              <img src={about.bannerUrl} alt="" draggable={false} className="size-full object-cover opacity-70" />
            ) : (
              <div className="account-banner size-full" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-raised via-raised/30 to-transparent" />
            <div className="absolute top-2 right-2 flex items-center gap-1.5">
              {channel?.live && (
                <span className="inline-flex items-center rounded-[5px] bg-signal px-1.5 py-px text-2xs font-bold tracking-wide text-signal-ink uppercase">
                  {t("Live")}
                </span>
              )}
              {level && (
                <span className="rounded-[5px] bg-black/75 px-1.5 py-px text-2xs font-semibold text-paper backdrop-blur-sm">
                  <span className="text-signal tabular">{levelPercent(level)}%</span> {t("to Lvl")} {level.level + 1}
                </span>
              )}
            </div>
          </div>
          <div className="-mt-7 flex flex-col items-center px-4 pb-3.5 text-center">
            <LevelAvatar user={user} level={level ?? null} live={channel?.live ?? false} />
            <div className="mt-2 flex items-center gap-1 font-display text-[0.9375rem] font-semibold text-paper">
              {user.name}
              {about?.verified && <BadgeCheck animateOnHover animateOnTap className="size-4 text-signal" aria-label={t("Verified")} />}
            </div>
            <div className="mt-0.5 text-2xs text-fog">
              {about?.followers != null ? (
                <>
                  <span className="font-mono text-mist tabular">{formatViewers(about.followers)}</span> {t("followers")}
                </>
              ) : (
                `kick.com/${slug}`
              )}
            </div>
            {partner && <PartnerBadge size="inline" className="mt-2" />}
          </div>
        </div>
      </div>

      {streak !== undefined && (
        <StreakRow
          days={streak}
          daily={daily}
          claiming={claim.isPending}
          claimError={claim.error}
          onClaim={(challenge) => claim.mutate(challenge)}
        />
      )}

      {/* Your follows at a glance. */}
      <div className="grid grid-cols-2 gap-2 px-2 pt-2">
        <Stat label={t("Following")} value={followCount} onClick={() => go("/following")} />
        <Stat label={t("Live now")} value={liveCount} accent={liveCount > 0} onClick={() => go("/following")} />
      </div>

      <div className="px-2 pt-2">
        <button
          type="button"
          role="menuitem"
          onClick={() => go(`/c/${slug}`)}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-hover text-[0.8125rem] font-semibold text-paper transition-colors duration-150 hover:bg-seam-strong focus-visible:bg-seam-strong active:scale-[0.99]"
        >
          <Tv className="size-4" />
          {t("View your channel")}
        </button>
      </div>

      {/* Without the in-app sign-in (Linux with no browser) there is no kick.com session to reconnect (Settings → Account says why). */}
      {kickSessionPossible && kickSession === "disconnected" && (
        <div className="mx-2 mt-2 flex items-center gap-2.5 rounded-md border border-amber/25 bg-amber/[0.07] px-3 py-2">
          <span className="min-w-0 flex-1 text-2xs leading-snug text-amber">{t("Follow sync is off — the kick.com session expired.")}</span>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              void signIn();
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-[5px] px-1.5 py-1 text-2xs font-semibold text-amber transition-colors hover:bg-amber/10"
          >
            <RefreshCw animateOnHover animateOnTap className="size-3" />
            {t("Reconnect")}
          </button>
        </div>
      )}

      <Divider />
      <div className="px-1.5">
        <Item
          icon={<LayoutDashboard animateOnHover animateOnTap size={24} />}
          label={t("Creator dashboard")}
          onClick={() => go(`/c/${slug}/mod`)}
        />
        <Item
          icon={<MessagesSquare />}
          label={t("SideChat")}
          external
          onClick={() => {
            onClose();
            openSideChat();
          }}
        />
        <Item icon={<Gift />} label={t("Drops")} onClick={() => go("/drops")} />
        <Item icon={<Crown />} label={t("Subscriptions")} onClick={() => go("/subscriptions")} />
        <Item icon={<Sparkles animateOnHover animateOnTap size={24} />} label={t("Collectibles")} onClick={() => go("/collectibles")} />
        <Item icon={<PartyPopper />} label={t("SideKick Wrapped")} onClick={() => go("/wrapped")} />
      </div>
      <Divider />
      <div className="px-1.5">
        <Item icon={<Heart animateOnHover animateOnTap size={24} />} label={t("Following")} onClick={() => go("/following")} />
        <TwitchRow />
        <LanguageRow />
        <Item
          icon={<Settings animateOnHover animateOnTap size={24} />}
          label={t("Settings")}
          onClick={() => {
            onClose();
            openSettings();
          }}
        />
      </div>
      <Divider />
      <div className="px-1.5 pb-1.5">
        <Item
          icon={<LogOut animateOnHover animateOnTap size={24} />}
          label={t("Sign out")}
          danger
          onClick={() => {
            onClose();
            void signOut();
          }}
        />
      </div>
    </div>
  );
}

function Stat({ label, value, accent = false, onClick }: { label: string; value: number; accent?: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex flex-col items-start rounded-md bg-raised px-3 py-2 text-left ring-1 ring-white/[0.04] transition-colors duration-150 hover:bg-hover focus-visible:bg-hover"
    >
      <span
        className={cn("flex items-center gap-1.5 font-mono text-[0.9375rem] font-semibold tabular", accent ? "text-signal" : "text-paper")}
      >
        {accent && (
          <span data-decor-anim className="size-1.5 rounded-full bg-signal motion-safe:animate-[signal-pulse_2s_ease-in-out_infinite]" />
        )}
        {value}
      </span>
      <span className="text-2xs text-fog">{t(label)}</span>
    </button>
  );
}

/** Sign in to Twitch (device code: the browser opens with the code filled in), or who is signed in and a way out. */
function TwitchRow() {
  const session = useTwitchSession();
  const icon = <SocialIcon platform="twitch" className="text-[#9146FF]" />;
  if (session.phase === "signed-in") {
    return <Item icon={icon} label={t("Sign out of Twitch ({login})", { login: session.login })} onClick={() => void signOutTwitch()} />;
  }
  if (session.phase === "pending") {
    return (
      <Item icon={icon} label={t("Confirm code {code} on Twitch · Cancel", { code: session.userCode })} onClick={cancelTwitchSignIn} />
    );
  }
  return <Item icon={icon} label={t("Sign in to Twitch")} external onClick={() => void startTwitchSignIn()} />;
}

function Item({
  icon,
  label,
  onClick,
  external = false,
  danger = false,
}: {
  icon: ReactNode;
  label: string;
  onClick(): void;
  external?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "group flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-[0.8125rem] font-medium outline-none transition-colors duration-100 [&>svg:first-child]:size-4",
        danger
          ? "text-mist hover:bg-alert/10 hover:text-alert focus-visible:bg-alert/10 focus-visible:text-alert"
          : "text-mist hover:bg-hover hover:text-paper focus-visible:bg-hover focus-visible:text-paper",
      )}
    >
      {icon}
      <span className="flex-1 text-left">{t(label)}</span>
      {external && (
        <SquareArrowOutUpRight
          animateOnHover
          animateOnTap
          className="size-3.5 text-fog opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      )}
    </button>
  );
}

/** The language, switched in place: a row above Settings with a button for each. */
function LanguageRow() {
  const language = useSettings((s) => s.language);
  return (
    <div
      role="group"
      aria-label={t("Language")}
      className="flex h-9 items-center gap-3 rounded-md px-2.5 text-[0.8125rem] font-medium text-mist"
    >
      <Languages className="size-4" />
      <span className="flex-1 text-left">{t("Language")}</span>
      <span className="flex gap-0.5 rounded-md bg-raised p-0.5 ring-1 ring-white/[0.04]">
        {LANGUAGES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={language === value}
            title={label}
            onClick={() => updateSettings({ language: value })}
            className={cn(
              "rounded px-2 py-0.5 text-2xs font-semibold transition-colors",
              language === value ? "bg-signal text-signal-ink" : "text-fog hover:bg-hover hover:text-paper",
            )}
          >
            {value.toUpperCase()}
          </button>
        ))}
      </span>
    </div>
  );
}

function Divider() {
  return <div className="mx-3 my-1.5 h-px bg-seam" />;
}

export function levelPercent(level: UserLevel): number {
  const span = level.progressXp + level.xpToNext;
  return span > 0 ? Math.floor((level.progressXp / span) * 100) : 0;
}

const RING = 31;
const RING_LENGTH = 2 * Math.PI * RING;

/** Avatar inside a green ring showing progress to the next level, with Kick's level badge under it. */
export function LevelAvatar({ user, level, live }: { user: KickUser; level: UserLevel | null; live: boolean }) {
  if (!level)
    return <Avatar src={user.avatarUrl} name={user.name} size={56} live={live} className={live ? undefined : "ring-4 ring-raised"} />;
  const progress = levelPercent(level) / 100;
  return (
    <div
      className="relative size-[72px]"
      title={t("Level {level} · {v2} / {v3} XP", {
        level: level.level,
        v2: level.progressXp.toLocaleString(),
        v3: (level.progressXp + level.xpToNext).toLocaleString(),
      })}
    >
      <svg viewBox="0 0 72 72" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="36" cy="36" r={RING} fill="var(--color-raised)" stroke="var(--color-seam-strong)" strokeWidth="4" />
        <circle
          cx="36"
          cy="36"
          r={RING}
          fill="none"
          stroke="var(--color-signal)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - progress)}
          className="transition-[stroke-dashoffset] duration-700 ease-out-quick"
        />
      </svg>
      <Avatar src={user.avatarUrl} name={user.name} size={56} className="absolute top-2 left-2" />
      <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 items-center">
        {level.badgeUrl ? (
          <img
            src={level.badgeUrl}
            alt={t("Level {level}", { level: level.level })}
            width={26}
            height={26}
            draggable={false}
            className="size-[26px] drop-shadow-[0_2px_4px_rgb(0_0_0/0.6)]"
          />
        ) : (
          <span className="rounded-md bg-signal px-1.5 text-2xs font-bold text-signal-ink tabular">{level.level}</span>
        )}
      </span>
    </div>
  );
}

const STREAK_STEPS = 5;

/**
 * Kick's daily-reward streak (days in a row, as filled steps) and today's
 * daily reward: watch-time progress, then a Claim button that keeps the streak.
 */
function StreakRow({
  days,
  daily,
  claiming,
  claimError,
  onClaim,
}: {
  days: number;
  daily: Challenge | undefined;
  claiming: boolean;
  claimError: unknown;
  onClaim(challenge: Challenge): void;
}) {
  const filled = days === 0 ? 0 : ((days - 1) % STREAK_STEPS) + 1;
  const claimable = daily ? isClaimable(daily) : false;
  const claimed = daily ? /claimed/i.test(daily.status) : false;
  const watchTime = daily?.conditionType.includes("minutes");
  return (
    <div className="mx-2 mt-2 rounded-lg bg-raised ring-1 ring-white/[0.04]">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <Flame className={cn("size-5 shrink-0", days > 0 ? "fill-amber/30 text-amber" : "text-fog")} />
        <div className="min-w-0 flex-1">
          <p className="text-[0.8125rem] font-semibold text-paper">
            {days > 0 ? t("{days}-day streak", { days: days }) : t("No streak yet")}
          </p>
          <p className="text-2xs text-fog">
            {t("Day")} {days > 0 ? days : 0} {t("· daily reward keeps it going")}
          </p>
        </div>
        <div className="flex gap-1" aria-hidden>
          {Array.from({ length: STREAK_STEPS }, (_, i) => (
            <span key={i} className={cn("h-3.5 w-3 -skew-x-[20deg] rounded-[2px]", i < filled ? "bg-signal" : "bg-seam-strong")} />
          ))}
        </div>
      </div>
      {daily && (
        <div className="flex items-center gap-3 border-t border-seam px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2 text-2xs">
              <span className="font-medium text-mist">{daily.name}</span>
              <span className="text-fog tabular">
                {claimed
                  ? t("Claimed today")
                  : watchTime
                    ? t("{v1} / {threshold} min", { v1: Math.min(daily.progress, daily.threshold), threshold: daily.threshold })
                    : `${Math.min(daily.progress, daily.threshold)} / ${daily.threshold}`}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-seam-strong">
              <div
                className="h-full rounded-full bg-signal transition-[width] duration-500"
                style={{ width: `${claimed ? 100 : daily.threshold > 0 ? Math.min(100, (daily.progress / daily.threshold) * 100) : 0}%` }}
              />
            </div>
            {Boolean(claimError) && <p className="mt-1 text-[0.625rem] text-alert">{describeError(claimError)}</p>}
          </div>
          {claimable && (
            <button
              type="button"
              role="menuitem"
              disabled={claiming}
              onClick={() => onClaim(daily)}
              className={cn("shrink-0 rounded-md px-2.5 py-1 text-2xs font-bold disabled:opacity-60", KEY_BASE, KEY_PRIMARY)}
            >
              {claiming ? t("Claiming…") : t("Claim")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
