import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Palette } from "lucide-react";
import { openLookEditor } from "@/app/ui";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { Check } from "@/components/animate-ui/icons/check";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { logInfo } from "@/lib/logger";
import { describeError } from "@/kick/errors";
import {
  getChatIdentity,
  IDENTITY_COLORS,
  MAX_BADGES_PER_SECTION,
  saveChatIdentity,
  selectedCount,
  toggleBadge,
  withColor,
  type BadgeSection,
  type ChatIdentity,
  type IdentityBadge,
} from "@/kick/unofficial/chatIdentity";
import { getChannelUser } from "@/kick/unofficial/channelUser";
import { isKickKey } from "@/lib/channelKey";
import { subscriberBadgeFor, type SubscriberBadge } from "@/kick/subscriberBadges";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { useSession } from "@/features/auth/session";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { Section } from "@/features/settings/controls";
import { roleBadgeIcon } from "./RoleBadges";
import { SideKickBadgeSvg, sideKickBadgeTitle } from "@/features/badges/SideKickChatBadges";
import {
  setOwnSideKickBadgeVisibility,
  sideKickBadgeLook,
  useOwnSideKickBadges,
  type OwnSideKickBadge,
} from "@/features/badges/sidekickBadges";
import { lookNameCss, tierFor } from "@/features/supporters/looks";
import { startLook } from "@/features/supporters/LookEditor";
import { supportError, useMySupport, useSaveSupport, type MySupport } from "@/features/supporters/mySupport";
import { SupporterHeart } from "@/features/supporters/SupporterHeart";
import { useLiveChat } from "./liveChat";
import { TwitchIdentityPanel } from "./TwitchIdentityPanel";
import { useTwitchSession } from "@/platforms/twitch/session";
import { t } from "@/i18n";

/**
 * Which badges show next to your name and the colour of it, like kick.com's chat settings: the colour and the global badges count
 * everywhere, the channel badges in the channel whose chat is open.
 */
export function IdentitySettings() {
  const slug = useLiveChat((s) => s.slug);
  const connected = useKickSession((s) => s.status === "connected");
  const kickSessionPossible = useKickSessionPossible();
  const userId = useSession((s) => s.user?.id ?? null);
  const myName = useSession((s) => s.user?.name ?? null);
  return (
    <Section title={t("Chat identity")}>
      {slug && !isKickKey(slug) ? (
        <div className="flex flex-col gap-3">
          <TwitchIdentityPanel channelKey={slug} />
          {userId !== null && <OwnSideKickBadgesSection userId={userId} username={myName} />}
        </div>
      ) : !connected || userId === null ? (
        <p className="text-xs text-fog">
          {kickSessionPossible
            ? t("Sign in to kick.com (Account) to choose your badges and the colour of your name.")
            : noKickSessionOnLinuxHint()}
        </p>
      ) : !slug ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-fog">{t("Open a channel's chat first: the badges you can show depend on the channel.")}</p>
          <OwnSideKickBadgesSection userId={userId} username={myName} />
        </div>
      ) : (
        <IdentityPanel slug={slug} userId={userId} />
      )}
    </Section>
  );
}

/**
 * The button on the message box, like kick.com's: it opens the identity panel above the box. Nothing needs the settings dialog, and
 * what is changed there waits for Save.
 */
export function IdentityButton({ slug, disabled }: { slug: string; disabled: boolean }) {
  const connected = useKickSession((s) => s.status === "connected");
  const userId = useSession((s) => s.user?.id ?? null);
  const myName = useSession((s) => s.user?.name ?? null);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const kick = isKickKey(slug);
  const twitchSignedIn = useTwitchSession((s) => s.phase === "signed-in");
  if (kick ? !connected || userId === null : !twitchSignedIn) return null;
  return (
    <div ref={rootRef} className="-ml-2 shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        aria-label={t("Chat identity")}
        aria-expanded={open}
        title={t("Chat identity: your badges and name colour")}
        className={cn(
          "flex size-8 items-center justify-center rounded-sm transition-colors duration-150",
          open ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
          disabled && "pointer-events-none opacity-40",
        )}
      >
        <BadgeCheck animateOnHover animateOnTap className="size-[18px]" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t("Chat identity")}
          className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[min(540px,70vh)] overflow-y-auto rounded-xl border border-seam bg-graphite p-4 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
        >
          <p className="mb-2.5 text-[0.8125rem] font-semibold text-paper">{t("Chat identity")}</p>
          {kick ? (
            userId !== null && <IdentityPanel slug={slug} userId={userId} />
          ) : (
            <div className="flex flex-col gap-3">
              <TwitchIdentityPanel channelKey={slug} />
              {userId !== null && <OwnSideKickBadgesSection userId={userId} username={myName} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A badge to choose: the chosen ones are filled, the rest are only words. */
const CHIP = "flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors";
const CHIP_ON = "bg-white/[0.09] text-paper";
const CHIP_OFF = "text-fog hover:bg-white/[0.05] hover:text-mist";

const NO_BADGES: readonly SubscriberBadge[] = [];

/** The subscriber badge as chat shows it for this viewer here: the channel's picture for their months, with the months in its name. */
function withChannelSubscriberBadge(identity: ChatIdentity, badges: readonly SubscriberBadge[], months: number): ChatIdentity {
  return {
    ...identity,
    badges: identity.badges.map((badge) =>
      badge.kind === "type" && badge.id === "subscriber"
        ? {
            ...badge,
            imageUrl: subscriberBadgeFor(Math.max(1, months), badges),
            label:
              months > 0 ? t("Subscriber · {months} {v2}", { months: months, v2: months === 1 ? t("month") : t("months") }) : badge.label,
          }
        : badge,
    ),
  };
}

/**
 * The editor. Changes are only a draft: the preview shows them, and nothing reaches Kick until Save (Discard drops the draft).
 */
function IdentityPanel({ slug, userId }: { slug: string; userId: number }) {
  const client = useQueryClient();
  const myName = useSession((s) => s.user?.name ?? "You");
  const webChannel = useWebChannel(slug).data;
  const channelId = webChannel?.channelId ?? null;
  const key = ["chat-identity", channelId, userId] as const;
  const identity = useQuery({
    queryKey: key,
    queryFn: () => getChatIdentity(channelId as number, userId),
    enabled: channelId !== null,
    staleTime: 60_000,
    retry: false,
  });
  // The subscriber badge is the channel's own picture for the months the viewer has subscribed.
  const subscriberBadges = webChannel?.subscriberBadges ?? NO_BADGES;
  const months = useQuery({
    queryKey: ["channel-user", slug, myName.toLowerCase()],
    queryFn: () => getChannelUser(slug, myName),
    enabled: isKickKey(slug),
    staleTime: 60_000,
    retry: false,
  }).data?.subscribedMonths;
  const [draft, setDraft] = useState<ChatIdentity | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ownSideKickBadges = useOwnSideKickBadges(userId, myName);

  if (channelId === null || identity.isPending) return <p className="text-xs text-fog">{t("Loading…")}</p>;
  if (!identity.data)
    return <p className="text-xs text-alert">{identity.error ? describeError(identity.error) : t("Couldn't load your identity.")}</p>;
  const working = draft ?? withChannelSubscriberBadge(identity.data, subscriberBadges, months ?? 0);

  const edit = (next: ChatIdentity) => {
    if (next === working) return;
    setSaved(false);
    setError(null);
    setDraft(next);
  };

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveChatIdentity(channelId, userId, draft);
      client.setQueryData(key, draft);
      setDraft(null);
      setSaved(true);
      logInfo(`identity: saved in ${slug}`);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Preview name={myName} identity={working} sideKickBadges={ownSideKickBadges} />
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium text-mist">{t("Name colour")}</p>
        <div className="flex flex-wrap gap-1.5">
          {IDENTITY_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => edit(withColor(working, color))}
              aria-label={color}
              aria-pressed={working.color.toLowerCase() === color.toLowerCase()}
              title={color}
              style={{ backgroundColor: color }}
              className="flex size-6 items-center justify-center rounded-full text-black/70 transition-transform hover:scale-110"
            >
              {working.color.toLowerCase() === color.toLowerCase() && (
                <Check animateOnHover animateOnTap className="size-3.5" strokeWidth={3} />
              )}
            </button>
          ))}
        </div>
      </div>
      <BadgeSectionList title={t("Global badges")} hint={t("show in every channel")} section="global" identity={working} onChange={edit} />
      <BadgeSectionList
        title={t("Channel badges")}
        hint={t("in {slug} only", { slug: slug })}
        section="channel"
        identity={working}
        onChange={edit}
      />
      <OwnSideKickBadgesSection userId={userId} username={myName} />
      <div className="flex items-center gap-2 pt-1">
        <Button size="sm" variant="primary" disabled={draft === null || saving} onClick={() => void save()}>
          {saving ? t("Saving…") : t("Save")}
        </Button>
        {draft !== null && !saving && (
          <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
            {t("Discard")}
          </Button>
        )}
        {draft !== null && !saving && (
          <span className="text-2xs text-fog">{t("Not saved yet: the preview is how chat will show you after Save.")}</span>
        )}
        {saved && draft === null && <span className="text-2xs text-signal">{t("Saved")}</span>}
      </div>
      {error && (
        <p className="text-xs text-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The badge's picture: the one Kick sends, or for the old kind (a type) Kick's artwork that the chat uses too. */
function badgeImage(badge: IdentityBadge): string | null {
  return badge.imageUrl ?? (badge.kind === "type" ? roleBadgeIcon(badge.id) : null);
}

function BadgeIcon({ badge }: { badge: IdentityBadge }) {
  const image = badgeImage(badge);
  return image ? <img src={image} alt="" draggable={false} referrerPolicy="no-referrer" className="size-4 object-contain" /> : null;
}

function BadgeChip({ badge }: { badge: IdentityBadge }) {
  const image = badgeImage(badge);
  return image ? (
    <img src={image} alt={t(badge.label)} title={t(badge.label)} draggable={false} referrerPolicy="no-referrer" className="h-4 w-auto" />
  ) : (
    <span title={t(badge.label)} className="rounded bg-raised px-1 py-px text-[0.625rem] leading-none font-semibold text-mist">
      {t(badge.label)}
    </span>
  );
}

/** The name as chat will show it: the chosen Kick and SideKick badges, then the name in its colour. */
function Preview({
  name,
  identity,
  sideKickBadges,
}: {
  name: string;
  identity: ChatIdentity;
  sideKickBadges: readonly OwnSideKickBadge[];
}) {
  const shown = identity.badges.filter((b) => b.selected);
  const shownSideKick = sideKickBadges.filter((b) => !b.hidden);
  const { data: me } = useMySupport();
  const support = me && me.state !== "none" && !me.badgeHidden ? me : null;
  const nameCss = support?.activeUntil && support.look ? lookNameCss(support.look) : null;
  return (
    <div className="flex items-center gap-1.5 text-[0.8125rem]">
      <span className="text-xs font-medium text-mist">{t("Preview")}</span>
      <span className="flex flex-1 items-center justify-end gap-1.5">
        {shown.map((badge) => (
          <BadgeChip key={badge.key} badge={badge} />
        ))}
        {shownSideKick.map((badge) => {
          const label = sideKickBadgeTitle(badge);
          return (
            <span key={badge.role} title={label} aria-label={label} className="inline-block size-4">
              <SideKickBadgeSvg role={sideKickBadgeLook(badge)} className="block size-full" />
            </span>
          );
        })}
        {support && startLook(support).heart && <OwnHeart me={support} />}
        <span className="font-semibold" style={nameCss ?? { color: identity.color || undefined }}>
          {name}
        </span>
      </span>
    </div>
  );
}

function OwnHeart({ me }: { me: MySupport }) {
  return (
    <SupporterHeart
      tier={tierFor(me.totalDays)}
      palette={me.look?.palette ?? "sidekick"}
      past={me.activeUntil === null}
      className="size-4 shrink-0"
    />
  );
}

/**
 * The supporter's heart and the colour of their name, each on its own and shown as chat will show it. The same switches as in Settings →
 * Support; turning one on while the whole support is hidden shows only that one.
 */
function SupportToggles({ me, name }: { me: MySupport; name: string }) {
  const { save, now } = useSaveSupport(me);
  const look = startLook(now);
  const active = me.activeUntil !== null;
  // The look is no longer theirs to change once the support ended, so a heart turned off there stays off.
  if (!active && !look.heart) return null;
  const heart = !now.badgeHidden && look.heart;
  const nameColor = !now.badgeHidden && look.nameColor;
  const change = (changes: { heart?: boolean; nameColor?: boolean }) =>
    save.mutate({ look: { ...startLook(me), heart, nameColor, ...changes }, ...(me.badgeHidden && { badgeHidden: false }) });
  return (
    <>
      <li>
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => (active ? change({ heart: !heart }) : save.mutate({ badgeHidden: heart }))}
          aria-pressed={heart}
          title={heart ? t("Click to hide your heart") : t("Click to show your heart")}
          className={cn(CHIP, heart ? CHIP_ON : CHIP_OFF)}
        >
          <span className={cn(!heart && "opacity-45")}>
            <OwnHeart me={me} />
          </span>
          {t("Heart")}
        </button>
      </li>
      {active && (
        <li>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => change({ nameColor: !nameColor })}
            aria-pressed={nameColor}
            title={
              nameColor ? t("Click to go back to your 7TV paint or chat colour") : t("Click to show your name in your supporter colours")
            }
            className={cn(CHIP, nameColor ? CHIP_ON : CHIP_OFF)}
          >
            <span
              className={cn("max-w-32 truncate font-semibold", !nameColor && "opacity-45")}
              style={lookNameCss({ ...look, nameColor: true }) ?? undefined}
            >
              {name}
            </span>
            {t("Name colour")}
          </button>
        </li>
      )}
      {save.error && (
        <li role="alert" className="basis-full text-2xs text-alert">
          {supportError(save.error)}
        </li>
      )}
    </>
  );
}

/** Lets a user toggle each of their own SideKick badges (Dev, Staff, CM, Partner, the supporter's heart) on or off individually. */
function OwnSideKickBadgesSection({ userId, username }: { userId: number; username: string | null }) {
  const badges = useOwnSideKickBadges(userId, username);
  const { data: me } = useMySupport();
  const supports = me !== undefined && me.state !== "none";
  if (badges.length === 0 && !supports) return null;
  const visibleCount = badges.filter((b) => !b.hidden).length + (supports && !me.badgeHidden && startLook(me).heart ? 1 : 0);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline gap-2 text-xs font-medium text-mist">
        {t("SideKick badges")}
        <span className="text-2xs font-normal text-fog">
          {t("visible in SideKick & SideChat")} · {visibleCount}/{badges.length + (supports ? 1 : 0)}
        </span>
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {badges.map((badge) => {
          const label = sideKickBadgeTitle(badge);
          const active = !badge.hidden;
          return (
            <li key={badge.role}>
              <button
                type="button"
                onClick={() => void setOwnSideKickBadgeVisibility(userId, badge.role, active)}
                aria-pressed={active}
                title={active ? t("Click to hide {badge}", { badge: label }) : t("Click to show {badge}", { badge: label })}
                className={cn(CHIP, active ? CHIP_ON : CHIP_OFF)}
              >
                <span className={cn("inline-block size-4", !active && "opacity-45")}>
                  <SideKickBadgeSvg role={sideKickBadgeLook(badge)} className="block size-full" />
                </span>
                {label}
              </button>
            </li>
          );
        })}
        {supports && <SupportToggles me={me} name={username ?? t("You")} />}
        {supports && (
          <li>
            <Button
              size="sm"
              className="h-8"
              onClick={openLookEditor}
              title={t("Colours, name, picture, frame and background of your card")}
            >
              <Palette className="size-3.5" />
              {t("Edit my look")}
            </Button>
          </li>
        )}
      </ul>
    </div>
  );
}

function BadgeSectionList({
  title,
  hint,
  section,
  identity,
  onChange,
}: {
  title: string;
  hint: string;
  section: BadgeSection;
  identity: ChatIdentity;
  onChange(next: ChatIdentity): void;
}) {
  const badges = identity.badges.filter((b) => b.section === section);
  const count = selectedCount(identity.badges, section);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline gap-2 text-xs font-medium text-mist">
        {t(title)}
        <span className="text-2xs font-normal text-fog">
          {t(hint)} · {count}/{MAX_BADGES_PER_SECTION}
        </span>
      </p>
      {badges.length === 0 ? (
        <p className="text-xs text-fog">{t("None to choose from.")}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {badges.map((badge) => {
            const full = !badge.selected && count >= MAX_BADGES_PER_SECTION;
            return (
              <li key={badge.key}>
                <button
                  type="button"
                  disabled={full}
                  onClick={() => void onChange(toggleBadge(identity, badge.key))}
                  aria-pressed={badge.selected}
                  title={
                    full ? t("Up to {MAX_BADGES_PER_SECTION} badges show", { MAX_BADGES_PER_SECTION: MAX_BADGES_PER_SECTION }) : badge.label
                  }
                  className={cn(CHIP, badge.selected ? CHIP_ON : CHIP_OFF, full && "cursor-not-allowed opacity-40 hover:bg-transparent")}
                >
                  <span className={cn(!badge.selected && "opacity-45")}>
                    <BadgeIcon badge={badge} />
                  </span>
                  {t(badge.label)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
