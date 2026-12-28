import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { getTwitchCardUser } from "@/platforms/twitch/channel";
import { channelHref, channelKey, parseChannelKey } from "@/lib/channelKey";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { AtSign, Flag, Gift, VolumeX } from "lucide-react";
import { ExternalLink } from "@/components/animate-ui/icons/external-link";
import { Star } from "@/components/animate-ui/icons/star";
import { Trash2 } from "@/components/animate-ui/icons/trash-2";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { X } from "@/components/animate-ui/icons/x";
import { openExternal } from "@/lib/open";
import { Avatar } from "@/components/Avatar";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { formatClock } from "@/lib/format";
import { renderMessage } from "@/kick/emotes";
import { describeError } from "@/kick/errors";
import type { ChatMessage } from "@/kick/types";
import { getChannelUser } from "@/kick/unofficial/channelUser";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { useKickSession } from "@/features/auth/kickSession";
import { useSession } from "@/features/auth/session";
import { isFriend, toggleFriend, useChatPrefs } from "./chatPrefs";
import { useChatterDecor } from "./chatterDecor";
import { insertIntoComposer } from "./composerBus";
import { muteAccount, unmuteAccount, useMutedUsers } from "./mutedUsers";
import { ChatText } from "./ChatLinks";
import { ModerationStatus, UserCardModeration } from "./UserCardModeration";
import { UserPunishments } from "./UserPunishments";
import { openChannelInApp } from "./ChannelLinkCard";
import { SideKickBadgeSvg, SideKickCardTitle, sideKickBadgeTitle } from "@/features/badges/SideKickChatBadges";
import { sideKickBadgeLook, useSideKickBadgesFor } from "@/features/badges/sidekickBadges";
import { useSettings } from "@/features/settings/settings";
import { resolveNamePaint } from "@/features/supporters/looks";
import { reportBackground } from "@/features/supporters/ownBackground";
import { cardNameCss, SupporterAvatar, SupporterCard, SupporterFacts } from "@/features/supporters/SupporterCard";
import { ChatHeart } from "@/features/supporters/SupporterHeart";
import { supportError } from "@/features/supporters/mySupport";
import { useSupporter, type Supporter } from "@/features/supporters/supporters";
import { UserMessageHistory } from "./UserMessageHistory";
import { useModeration } from "./useModeration";
import { t, tn } from "@/i18n";

const CARD_WIDTH = 380;
const RECENT_MESSAGES = 5;
const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const shortDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "numeric", year: "2-digit" });

function monthsLabel(months: number): string {
  return tn(months, "{count} month", "{count} months");
}

/** "2 yr", "5 mo" or "12 d" since the account was made. */
function accountAge(created: number): string {
  const days = Math.max(0, Math.floor((Date.now() - created) / 86_400_000));
  if (days >= 365) return `${Math.floor(days / 365)} yr`;
  if (days >= 30) return `${Math.floor(days / 30)} mo`;
  return `${days} d`;
}

type CardTab = "messages" | "punishments" | "moderate";

const ROLE_STYLE: Record<string, string> = {
  owner: "bg-amber/15 text-amber",
  moderator: "bg-signal-soft text-signal",
  staff: "bg-sky-400/15 text-sky-300",
};

/**
 * A chatter's card (click a name or an @mention in chat): a banner in their
 * chat colour, avatar, badges, follow / sub / account age, their latest
 * messages here, and actions — mention, friend, open on Kick. Closes on Esc
 * or a click outside.
 */
export function UserCard({
  slug,
  username,
  anchor,
  messages,
  canMention = true,
  onClose,
}: {
  slug: string;
  username: string;
  anchor: DOMRect;
  /** This chat's messages, to show the user's latest. */
  messages: readonly ChatMessage[];
  /** False where there is no message box to put the mention into (a recording). */
  canMention?: boolean;
  onClose(): void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const { words } = useCatalog();
  const friends = useChatPrefs((s) => s.friends);
  // On a Twitch channel the card comes from Twitch (its badges from what they wrote here); muting and gifting are Kick's.
  const twitch = parseChannelKey(slug).platform === "twitch";
  const user = useQuery({
    queryKey: ["channel-user", slug, username.toLowerCase()],
    queryFn: () =>
      twitch
        ? getTwitchCardUser(
            username,
            messages.findLast((m) => m.sender.username.toLowerCase() === username.toLowerCase())?.sender.badges ?? [],
          )
        : getChannelUser(slug, username),
    staleTime: 60_000,
  });
  const decor = useChatterDecor(user.data?.id ?? -1, twitch ? "twitch" : "kick");
  const moderation = useModeration(slug);
  const channelId = useWebChannel(slug).data?.channelId ?? null;
  const lower = username.toLowerCase();
  const own = messages.filter((m) => m.sender.username.toLowerCase() === lower);
  const recent = own.filter((m) => !m.deleted).slice(-RECENT_MESSAGES);
  const color = own.find((m) => m.sender.color)?.sender.color ?? null;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const placed = useCardPlacement(rootRef, anchor);
  // Dragged by its header, the card stays where it was put (kept inside the window).
  const [moved, setMoved] = useState<{ left: number; top: number } | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const { left, top } = moved ?? placed;
  const maxHeight = placed.maxHeight;
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("button, a, input, img[role=button]")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, left, top };
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const card = rootRef.current;
    if (!d || !card) return;
    setMoved({
      left: Math.max(EDGE, Math.min(d.left + event.clientX - d.x, window.innerWidth - CARD_WIDTH - EDGE)),
      top: Math.max(EDGE, Math.min(d.top + event.clientY - d.y, window.innerHeight - card.offsetHeight - EDGE)),
    });
  };
  const onDragEnd = () => {
    drag.current = null;
  };
  const friend = isFriend(friends, username);
  const data = user.data;
  const supporterLooks = useSettings((s) => s.supporterLooks);
  const preferSevenTv = useSettings((s) => s.preferSevenTv);
  // The id from their messages, so the card does not change its look when the details arrive.
  const known = useSupporter(
    twitch ? "twitch" : "kick",
    data?.id ?? own.at(-1)?.sender.id ?? null,
    twitch ? (data?.slug ?? username) : null,
  );
  const supporter = supporterLooks ? known : null;
  // Someone whose support ended keeps only the grey heart.
  const wearing = supporter && !supporter.past ? supporter : null;
  const paint = resolveNamePaint({ supporter, sevenTv: decor.sevenTv?.paint, preferSevenTv, css: cardNameCss });
  const sidekickBadgesEnabled = useSettings((s) => s.sidekickBadges);
  const resolvedSideKickBadges = useSideKickBadgesFor(twitch ? "twitch" : "kick", data?.id ?? null, data?.username ?? username);
  const sidekickBadges = sidekickBadgesEnabled ? resolvedSideKickBadges : [];
  const primarySideKickBadge = sidekickBadges[0] ?? null;
  const badgeAccent = primarySideKickBadge ? "var(--color-signal)" : null;
  const target = data ? { id: data.id, username: data.username } : null;
  // Muting is the viewer's own list on kick.com: needs the website session, and nobody mutes themselves.
  const webSession = useKickSession((s) => s.status === "connected");
  const myName = useSession((s) => s.user?.name ?? null);
  const muted = useMutedUsers((s) => (target ? s.users.some((u) => u.id === target.id) : false));
  const canMute = !twitch && webSession && target !== null && myName?.toLowerCase() !== target.username.toLowerCase();
  const [muteError, setMuteError] = useState<string | null>(null);
  const toggleMute = () => {
    if (!target) return;
    setMuteError(null);
    void (muted ? unmuteAccount(target) : muteAccount(target)).catch((error: unknown) => setMuteError(describeError(error)));
  };
  const showModeration =
    target !== null && moderation.canModerate(target, data?.role ? [{ type: data.role === "owner" ? "broadcaster" : data.role }] : []);
  // What the card was built on, for a report ("the card shows no timeout" is only answerable from this).
  useEffect(() => {
    if (user.isPending) return;
    if (user.error) {
      logInfo(`card: ${slug} user=${username} failed: ${describeError(user.error)}`);
      return;
    }
    if (data) {
      const ban = data.ban
        ? data.ban.permanent
          ? "permanent"
          : `timeout until ${new Date(data.ban.expiresAt ?? 0).toISOString()}`
        : "none";
      logInfo(`card: ${slug} user=${data.username} id=${data.id} role=${data.role ?? "none"} ban=${ban} moderationShown=${showModeration}`);
    }
  }, [slug, username, user.isPending, user.error, data?.id, data?.ban?.permanent, data?.ban?.expiresAt, showModeration]);

  const myKickId = useSession((s) => s.user?.id ?? null);
  const ownBackground = wearing?.ownBackground ?? null;
  // The server counts one report per Kick account.
  const canReport = ownBackground !== null && myKickId !== null && wearing?.kickUserId !== myKickId;
  const [reported, setReported] = useState(false);
  const report = () => {
    if (!ownBackground) return;
    setMuteError(null);
    void reportBackground(ownBackground)
      .then(() => setReported(true))
      .catch((error: unknown) => setMuteError(supportError(error)));
  };

  const canHistory = moderation.can && webSession && target !== null && channelId !== null;
  const tabs: Array<{ id: CardTab; label: string }> = [
    { id: "messages", label: "Messages" },
    ...(moderation.can && target ? [{ id: "punishments" as const, label: "Punishments" }] : []),
    ...(showModeration ? [{ id: "moderate" as const, label: "Moderate" }] : []),
  ];
  const [chosen, setChosen] = useState<CardTab>("messages");
  const tab = tabs.some((t) => t.id === chosen) ? chosen : "messages";
  const openProfile = () => {
    openChannelInApp(twitch ? channelKey("twitch", data?.slug ?? username) : (data?.slug ?? username));
    onClose();
  };

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-label={t("{username}'s card", { username: username })}
      style={{
        left,
        top,
        width: CARD_WIDTH,
        maxHeight,
        ...(badgeAccent && !wearing ? { borderColor: `color-mix(in srgb, ${badgeAccent} 28%, transparent)` } : {}),
      }}
      className={cn(
        "fixed z-50 flex flex-col motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]",
        !wearing && "overflow-hidden rounded-2xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)]",
      )}
    >
      <CardShell supporter={wearing}>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
          <div
            className={cn(
              "flex cursor-grab touch-none items-start gap-3 px-4 active:cursor-grabbing",
              wearing ? "flex-wrap pt-14 pl-6" : "pt-4",
            )}
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
          >
            <div className="relative shrink-0">
              {wearing ? (
                <SupporterAvatar supporter={wearing}>
                  <Avatar src={data?.avatarUrl ?? null} name={username} size={72} className="block ring-0" />
                </SupporterAvatar>
              ) : (
                <span
                  className="block rounded-full"
                  style={badgeAccent ? { boxShadow: `0 0 0 2px color-mix(in srgb, ${badgeAccent} 48%, transparent)` } : undefined}
                >
                  <Avatar src={data?.avatarUrl ?? null} name={username} size={56} className={badgeAccent ? "block ring-0" : "block"} />
                </span>
              )}
              {primarySideKickBadge && (
                <span
                  role="img"
                  aria-label={sideKickBadgeTitle(primarySideKickBadge)}
                  title={sideKickBadgeTitle(primarySideKickBadge)}
                  className="absolute -right-0.5 -bottom-0.5 flex size-[22px] items-center justify-center rounded-full bg-graphite p-[3px] ring-1 ring-white/10"
                >
                  <SideKickBadgeSvg role={sideKickBadgeLook(primarySideKickBadge)} className="block size-full" />
                </span>
              )}
            </div>
            <div // Under the picture, where the background has faded and no ornament reaches.
              className={cn("min-w-0", wearing ? "order-last -ml-2 basis-full" : "flex-1 pt-0.5")}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                {decor.sevenTv?.badge && (
                  <img
                    src={decor.sevenTv.badge.url}
                    alt={decor.sevenTv.badge.tooltip}
                    title={decor.sevenTv.badge.tooltip}
                    className="h-[18px] w-auto"
                  />
                )}
                {/* The name opens their channel in the app. */}
                <button
                  type="button"
                  onClick={openProfile}
                  // Middle click (or Ctrl+click) opens it in a new panel instead.
                  data-tab-path={channelHref(
                    twitch ? channelKey("twitch", data?.slug ?? username) : (data?.slug ?? username.toLowerCase().replace(/_/g, "-")),
                  )}
                  title={t("Open their channel")}
                  className="max-w-full truncate rounded-sm text-left text-lg font-bold tracking-tight hover:underline hover:decoration-1 hover:underline-offset-4"
                  style={paint ?? { color: color ?? "var(--color-paper)" }}
                >
                  {data?.username ?? username}
                </button>
                {supporter && <ChatHeart supporter={supporter} />}
                {data?.role && (
                  <span
                    className={cn(
                      "rounded-[4px] px-1.5 py-px text-[0.625rem] font-bold tracking-[0.06em] uppercase",
                      ROLE_STYLE[data.role],
                    )}
                  >
                    {data.role}
                  </span>
                )}
                {data && data.badges.length > 0 && (
                  <span className="flex shrink-0 items-center gap-1">
                    {data.badges.map((b) => (
                      <img key={b.imageUrl} src={b.imageUrl} alt={b.name} title={b.name} className="size-[18px]" />
                    ))}
                  </span>
                )}
              </div>
              <SideKickCardTitle badges={sidekickBadges} />
              <p className={cn("text-xs text-fog", sidekickBadges.length > 0 ? "mt-1" : "mt-0.5")}>
                {data?.followingSince
                  ? t("Following since {v1}", { v1: dateFormat.format(data.followingSince) })
                  : user.isPending
                    ? " "
                    : t("Not following")}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close")}
              className={cn(
                "-mt-1 -mr-1 rounded-lg p-1.5 text-fog transition-colors hover:bg-raised hover:text-paper",
                // Above a frame that reaches into the corner, and readable on any background.
                wearing && "relative z-20 ml-auto bg-graphite/80",
              )}
            >
              <X animateOnHover animateOnTap className="size-4" />
            </button>
          </div>

          {wearing && <SupporterFacts supporter={wearing} />}

          {showModeration && target && <ModerationStatus moderation={moderation} target={target} ban={data?.ban ?? null} />}

          <div className="mx-4 mt-3 grid grid-cols-3 rounded-xl bg-ink/70">
            {user.isPending ? (
              <>
                <Skeleton className="h-[46px] rounded-lg" />
                <Skeleton className="h-[46px] rounded-lg" />
                <Skeleton className="h-[46px] rounded-lg" />
              </>
            ) : user.error ? (
              <p className="col-span-3 px-3 py-2 text-xs text-fog">
                {t("Details unavailable.")} {describeError(user.error)}
              </p>
            ) : (
              data && (
                <>
                  <Stat
                    label={t("Following")}
                    value={data.followingSince ? shortDate.format(data.followingSince) : "—"}
                    title={data.followingSince ? t("Since {v1}", { v1: dateFormat.format(data.followingSince) }) : t("Not following")}
                  />
                  <Stat
                    label={t("Subscribed")}
                    value={data.subscribedMonths > 0 ? `${data.subscribedMonths} mo` : "—"}
                    title={data.subscribedMonths > 0 ? monthsLabel(data.subscribedMonths) : t("Not subscribed")}
                    highlight={data.subscribedMonths > 0}
                  />
                  <Stat
                    label={t("Account")}
                    value={data.accountCreated ? accountAge(data.accountCreated) : "—"}
                    title={data.accountCreated ? t("Created {v1}", { v1: dateFormat.format(data.accountCreated) }) : undefined}
                  />
                </>
              )
            )}
          </div>

          {muteError && <p className="px-4 pt-2 text-xs text-alert">{muteError}</p>}
          <div className="flex gap-1.5 px-4 pt-3">
            {canMention && (
              <CardAction
                onClick={() => {
                  insertIntoComposer(`@${username}`);
                  onClose();
                }}
              >
                <AtSign className="size-3.5" />
                {t("Mention")}
              </CardAction>
            )}
            <CardAction
              onClick={() => toggleFriend(username)}
              active={friend}
              title={friend ? t("Remove from friends") : t("Add to friends")}
            >
              <Star animateOnHover animateOnTap className={cn("size-3.5", friend && "fill-current")} />
              {t("Friend")}
            </CardAction>
            {canMute && (
              <CardAction onClick={toggleMute} active={muted}>
                {muted ? <Volume2 animateOnHover animateOnTap className="size-3.5" /> : <VolumeX className="size-3.5" />}
                {muted ? t("Unmute") : t("Mute")}
              </CardAction>
            )}
            {/* Like kick.com's own card: only for someone without a sub. */}
            {canMute && data?.subscribedMonths === 0 && (
              <button
                type="button"
                aria-label={t("Gift a sub")}
                title={t("Gift a sub: opens kick.com's chat, where you click their name and press Gift a sub")}
                onClick={() => void call("open_kick_chat", { slug }).catch((error: unknown) => setMuteError(describeError(error)))}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-mist transition-colors duration-150 hover:bg-hover hover:text-signal"
              >
                <Gift className="size-3.5" />
              </button>
            )}
            {canReport && (
              <button
                type="button"
                disabled={reported}
                aria-label={reported ? t("Background reported") : t("Report the background")}
                title={reported ? t("Background reported") : t("Report the background")}
                onClick={report}
                className={cn(
                  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised transition-colors duration-150",
                  reported ? "text-alert" : "text-mist hover:bg-hover hover:text-alert",
                )}
              >
                <Flag className={cn("size-3.5", reported && "fill-current")} />
              </button>
            )}
            <button
              type="button"
              aria-label={twitch ? t("Open on Twitch") : t("Open on kick.com")}
              title={twitch ? t("Open on Twitch") : t("Open on kick.com")}
              onClick={() =>
                void openExternal(
                  twitch
                    ? `https://www.twitch.tv/${encodeURIComponent(data?.slug ?? username)}`
                    : `https://kick.com/${encodeURIComponent(data?.slug ?? username)}`,
                )
              }
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-raised text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
            >
              <ExternalLink animateOnHover animateOnTap className="size-3.5" />
            </button>
          </div>

          {tabs.length > 1 && (
            <div role="tablist" className="mx-4 mt-3 flex gap-5 shadow-[inset_0_-1px_0_var(--color-seam)]">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setChosen(item.id)}
                  className={cn(
                    "relative pt-2 pb-2.5 text-xs font-semibold transition-colors",
                    tab === item.id
                      ? "text-paper after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-signal"
                      : "text-fog hover:text-mist",
                  )}
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
          )}

          <div className="px-4 pt-3 pb-4" key={tab}>
            {tab === "messages" &&
              (canHistory ? (
                // Kick keeps everything a chatter wrote; a moderator may read it (it needs the website session).
                <UserMessageHistory slug={slug} channelId={channelId} userId={target.id} words={words} embedded />
              ) : recent.length > 0 ? (
                <div className="rounded-xl bg-ink/50 px-3 py-2.5 ring-1 ring-white/[0.04]">
                  <p className="mb-1.5 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{t("Recent messages")}</p>
                  <ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto text-[0.8125rem] leading-snug" data-selectable>
                    {recent.map((m) => (
                      <li key={m.id} className="group/msg flex gap-2 break-words text-paper/90">
                        <time className="shrink-0 pt-px font-mono text-[0.625rem] leading-[1.125rem] text-fog tabular">
                          {formatClock(m.createdAt)}
                        </time>
                        <span className="min-w-0 flex-1">
                          {renderMessage(m.parts, words).map((part, i) =>
                            part.type === "text" ? <ChatText key={i} text={part.text} /> : <EmoteStack key={i} emotes={part.emotes} />,
                          )}
                        </span>
                        {showModeration && !m.pending && (
                          <button
                            type="button"
                            onClick={() => void moderation.remove(m.id)}
                            aria-label={t("Delete message")}
                            title={t("Delete message")}
                            className="h-fit shrink-0 rounded-md p-1 text-fog opacity-0 transition-[opacity,color] group-hover/msg:opacity-100 hover:text-alert focus-visible:opacity-100"
                          >
                            <Trash2 animateOnHover animateOnTap className="size-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-fog">{t("Nothing from them in this chat yet.")}</p>
              ))}
            {tab === "punishments" && target && <UserPunishments slug={slug} userId={target.id} />}
            {tab === "moderate" && target && <UserCardModeration moderation={moderation} target={target} ban={data?.ban ?? null} />}
          </div>
        </div>
      </CardShell>
    </div>,
    document.body,
  );
}

/** The plain card, or the one a supporter dressed up. */
function CardShell({ supporter, children }: { supporter: Supporter | null; children: ReactNode }) {
  return supporter ? <SupporterCard supporter={supporter}>{children}</SupporterCard> : children;
}

function Stat({ label, value, title, highlight = false }: { label: string; value: string; title?: string; highlight?: boolean }) {
  return (
    <div className="min-w-0 px-3 py-2 not-first:shadow-[inset_1px_0_0_var(--color-seam)]" title={title}>
      <p className="text-[0.625rem] font-medium tracking-[0.04em] text-fog uppercase">{t(label)}</p>
      <p className={cn("truncate text-[0.8125rem] font-semibold tabular", highlight ? "text-signal" : "text-paper")}>{value}</p>
    </div>
  );
}

function CardAction({
  onClick,
  active = false,
  title,
  children,
}: {
  onClick(): void;
  active?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        "inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-150",
        active ? "bg-signal-soft text-signal hover:bg-signal/20" : "bg-raised text-mist hover:bg-hover hover:text-paper",
      )}
    >
      {children}
    </button>
  );
}

const EDGE = 8;
const GAP = 6;

/**
 * Below the name, or above it when there's no room, and always inside the
 * window: measured, so it follows the card growing as data loads and the
 * window resizing. Taller than the window, it scrolls.
 */
function useCardPlacement(ref: RefObject<HTMLDivElement | null>, anchor: DOMRect) {
  const [height, setHeight] = useState(0);
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    setHeight(node.offsetHeight);
    const observer = new ResizeObserver(() => setHeight(node.offsetHeight));
    observer.observe(node);
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [ref]);

  const maxHeight = viewport.height - EDGE * 2;
  const h = Math.min(height, maxHeight);
  const left = Math.max(EDGE, Math.min(anchor.left, viewport.width - CARD_WIDTH - EDGE));
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - h;
  const fitted = below + h <= viewport.height - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, viewport.height - EDGE - h);
  // The side is chosen once (when measured): a taller tab later only nudges the card up to fit, it doesn't flip it.
  const first = useRef<number | null>(null);
  if (first.current === null && height > 0) first.current = fitted;
  const top = first.current === null ? fitted : Math.max(EDGE, Math.min(first.current, viewport.height - EDGE - h));
  return { left, top, maxHeight };
}
