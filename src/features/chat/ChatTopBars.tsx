import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { Coins, Gift, Heart, Star } from "lucide-react";
import { getChannelGoals, type GoalType } from "@/kick/unofficial/goals";
import { useSettled } from "@/hooks/useSettled";
import { ChevronDown } from "@/components/animate-ui/icons/chevron-down";
import { ChevronLeft } from "@/components/animate-ui/icons/chevron-left";
import { ChevronRight } from "@/components/animate-ui/icons/chevron-right";
import { Pin } from "@/components/animate-ui/icons/pin";
import { PinOff } from "@/components/animate-ui/icons/pin-off";
import { cn } from "@/lib/cn";
import { linkify } from "@/lib/linkify";
import { kickChannelSlug } from "@/kick/channelLink";
import { linkChip, openChannelInApp } from "./ChannelLinkCard";
import { renderMessage } from "@/kick/emotes";
import { getGiftLeaderboards, getKicksLeaderboards, type Gifter, type GiftLeaderboards } from "@/kick/unofficial/leaderboards";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { RoleBadges } from "./RoleBadges";
import type { ChatBuffer } from "./chatBuffer";
import { useModeration } from "./useModeration";
import { t } from "@/i18n";

/** Pins the viewer slid away this session, by message id. */
const hiddenPins = new Set<string>();

/**
 * The message a moderator pinned, above the chat list (never over it), shown
 * in full. Hiding slides it off to the right while its row closes; a small tab
 * stays on the right edge to slide it back.
 */
export function PinnedMessageBanner({ buffer, slug }: { buffer: ChatBuffer; slug: string }) {
  const pinned = useSyncExternalStore(buffer.subscribe, () => buffer.getSnapshot().pinned);
  const moderation = useModeration(slug);
  const { words } = useCatalog();
  const [, rerender] = useState(0);
  const content = useMemo(() => (pinned ? renderMessage(pinned.message.parts, words) : []), [pinned, words]);

  if (!pinned) return null;
  const { message, pinnedBy } = pinned;
  const hidden = hiddenPins.has(message.id);
  const setHidden = (hide: boolean) => {
    if (hide) hiddenPins.add(message.id);
    else hiddenPins.delete(message.id);
    rerender((n) => n + 1);
  };

  return (
    // relative: the tab that brings the message back is placed against this banner's own spot, so it follows
    // the poll and the prediction above whether they are open or folded.
    <div className="relative shrink-0">
      {/* Two steps, so it reads as sliding away: hiding slides the card out to the right,
          then closes its row (rows 1fr → 0fr animates height, unlike height: auto);
          showing opens the row first, then slides the card back in. */}
      <div
        className={cn(
          "grid shrink-0 transition-[grid-template-rows] duration-200 ease-out-quick",
          hidden ? "grid-rows-[0fr] delay-[280ms]" : "grid-rows-[1fr] delay-0",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            key={message.id}
            aria-hidden={hidden}
            className={cn(
              "relative mx-2 mt-1 mb-1.5 overflow-hidden rounded-xl bg-gradient-to-br from-signal/[0.11] via-raised to-raised ring-1 ring-signal/25 shadow-[0_8px_24px_-14px_rgb(0_0_0/0.7)] transition-[transform,translate,scale,opacity] duration-300 ease-out-quick motion-safe:animate-[pop-in_220ms_ease-out]",
              hidden ? "translate-x-[calc(100%+16px)] delay-0" : "translate-x-0 delay-200",
            )}
          >
            {/* An accent down the left edge, like a quote, and a soft glow behind the pin. */}
            <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-signal to-signal/30" />
            <span aria-hidden className="pointer-events-none absolute -top-8 -left-6 size-24 rounded-full bg-signal/15 blur-2xl" />
            <div className="relative flex items-center gap-2 pt-2 pr-2.5 pl-3.5 text-2xs text-fog">
              <span className="grid size-5 shrink-0 place-items-center rounded-md bg-signal/15 text-signal ring-1 ring-signal/25">
                <Pin animateOnHover animateOnTap className="size-3 fill-signal/30" />
              </span>
              <span className="shrink-0 font-semibold tracking-[0.08em] text-signal uppercase">{t("Pinned message")}</span>
              <span className="min-w-0 flex-1 truncate">
                <span className="text-fog/60">· </span>
                {t("Pinned by")}{" "}
                <span className="font-semibold" style={{ color: pinnedBy?.color ?? undefined }}>
                  {pinnedBy?.username ?? t("a moderator")}
                </span>
              </span>
              {moderation.can && (
                <button
                  type="button"
                  tabIndex={hidden ? -1 : 0}
                  onClick={() => void moderation.unpin()}
                  aria-label={t("Unpin the message")}
                  title={t("Unpin for everyone")}
                  className="inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-2xs font-semibold text-alert transition-colors hover:bg-alert/15"
                >
                  <PinOff animateOnHover animateOnTap className="size-3" />
                  {t("Unpin")}
                </button>
              )}
              <button
                type="button"
                tabIndex={hidden ? -1 : 0}
                onClick={() => setHidden(true)}
                aria-label={t("Hide pinned message")}
                title={t("Hide")}
                className="-mr-1 rounded p-0.5 transition-colors hover:bg-hover hover:text-paper"
              >
                <ChevronRight animateOnHover animateOnTap className="size-4" />
              </button>
            </div>
            <p className="relative pt-1.5 pr-3 pb-2.5 pl-3.5 text-[0.8125rem] leading-snug break-words text-paper">
              <RoleBadges roles={message.sender.roles} />
              <span className="font-semibold" style={{ color: message.sender.color ?? undefined }}>
                {message.sender.username}
              </span>
              <span className="text-fog">: </span>
              {content.map((part, index) =>
                part.type === "emote" ? (
                  <EmoteStack key={index} emotes={part.emotes} />
                ) : (
                  linkify(part.text).map((t, i) => {
                    if (t.kind !== "link") return <span key={`${index}:${i}`}>{t.text}</span>;
                    const channel = kickChannelSlug(t.url);
                    const link = (
                      <a
                        key={`${index}:${i}`}
                        href={t.url}
                        tabIndex={hidden ? -1 : 0}
                        onClick={(e) => {
                          e.preventDefault();
                          if (channel) openChannelInApp(channel);
                          else void openExternal(t.url);
                        }}
                        className="text-signal underline decoration-signal/40 underline-offset-2 hover:decoration-signal"
                      >
                        {t.text}
                      </a>
                    );
                    return linkChip(t.url, link, `${index}:${i}`) ?? link;
                  })
                ),
              )}
            </p>
          </div>
        </div>
      </div>
      {/* The tab on the right edge while it's away: over the chat list's top margin, right under the poll and prediction. */}
      <button
        type="button"
        onClick={() => setHidden(false)}
        tabIndex={hidden ? 0 : -1}
        aria-label={t("Show pinned message")}
        title={t("Pinned message")}
        className={cn(
          "absolute top-1.5 right-0 z-20 flex h-8 items-center gap-0.5 rounded-l-lg border-y border-l border-signal-line/50 bg-raised pr-1.5 pl-1 text-signal shadow-[var(--shadow-pop)] transition-[transform,translate,scale,opacity] duration-300 ease-out-quick",
          hidden ? "translate-x-0 opacity-100 delay-[420ms]" : "pointer-events-none translate-x-full opacity-0 delay-0",
        )}
      >
        <ChevronLeft animateOnHover animateOnTap className="size-3.5" />
        <Pin animateOnHover animateOnTap className="size-3.5" />
      </button>
    </div>
  );
}

type Board = "week" | "month" | "allTime";
const BOARD_LABEL: Record<Board, string> = {
  get week() {
    return t("This week");
  },
  get month() {
    return t("This month");
  },
  get allTime() {
    return t("All time");
  },
};
const MEDAL = ["text-[#f5c518]", "text-[#c0c7cf]", "text-[#cd7f32]"];
const REFRESH_MS = 2 * 60_000;
const KICKS_REFRESH_MS = 5 * 60_000;
const TICKER_COUNT = 10;
/** Ticker speed. */
const PX_PER_SECOND = 35;

type Kind = "subs" | "kicks";
const KIND_LABEL: Record<Kind, string> = {
  get subs() {
    return t("Subs");
  },
  get kicks() {
    return t("KICKs");
  },
};

const boardsOf = (data: GiftLeaderboards | undefined): Board[] =>
  (["week", "month", "allTime"] as const).filter((b) => data?.enabled[b] !== false && (data?.[b].length ?? 0) > 0);

/** Top sub and KICKs gifters as a slim scrolling strip under the chat header (like kick.com); click for the full board. */
export function GiftLeaderboard({ slug, channelId }: { slug: string; channelId?: number }) {
  const subs = useQuery({
    queryKey: ["gift-leaderboards", slug],
    queryFn: () => getGiftLeaderboards(slug),
    enabled: useSettled(slug),
    staleTime: 60_000,
    refetchInterval: REFRESH_MS,
  });
  const kicks = useQuery({
    queryKey: ["kicks-leaderboards", channelId],
    queryFn: () => getKicksLeaderboards(channelId!),
    enabled: useSettled(channelId) && channelId !== undefined,
    // KICKs boards move slowly and share web.kick.com's limit with the chat history: asked less often than the sub boards.
    staleTime: 4 * 60_000,
    refetchInterval: KICKS_REFRESH_MS,
  });
  const [open, setOpen] = useState(false);
  const [kindChoice, setKindChoice] = useState<Kind | null>(null);
  const [choice, setChoice] = useState<Board | null>(null);
  const kinds = (["subs", "kicks"] as const).filter((k) => boardsOf((k === "subs" ? subs : kicks).data).length > 0);
  const kind = kindChoice && kinds.includes(kindChoice) ? kindChoice : kinds[0];
  const data = kind === "kicks" ? kicks.data : subs.data;
  const boards = boardsOf(data);
  const board = choice && boards.includes(choice) ? choice : boards[0];
  if (!kind || !data || !board) return null;
  const list = data[board];
  const Icon = kind === "kicks" ? Coins : Gift;
  const tab = (selected: boolean) =>
    cn(
      "rounded-md px-2 py-0.5 text-2xs font-medium transition-colors",
      selected ? "bg-signal-soft text-signal" : "text-fog hover:text-paper",
    );

  return (
    <div className="shrink-0 border-y border-seam/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-2 pr-3 pl-4 text-left transition-colors hover:bg-hover/40"
        title={
          kind === "kicks"
            ? t("Top KICKs gifters · {v1}", { v1: BOARD_LABEL[board] })
            : t("Top sub gifters · {v1}", { v1: BOARD_LABEL[board] })
        }
      >
        <Icon className="size-3.5 shrink-0 text-amber" />
        <Ticker gifters={list.slice(0, TICKER_COUNT)} />
        <ChevronDown
          animateOnHover
          animateOnTap
          className={cn("size-3.5 shrink-0 text-fog transition-transform duration-150", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="border-t border-seam/70 px-3 pt-2 pb-2.5 motion-safe:animate-[fade-in_120ms_ease-out]">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            {kinds.length > 1 ? (
              <div role="tablist" aria-label={t("Top gifters")} className="flex gap-0.5">
                {kinds.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={k === kind}
                    onClick={() => setKindChoice(k)}
                    className={tab(k === kind)}
                  >
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-2xs font-semibold tracking-[0.06em] text-fog uppercase">{t("Top gifters")}</p>
            )}
            {boards.length > 1 && (
              <div role="tablist" className="flex gap-0.5">
                {boards.map((b) => (
                  <button
                    key={b}
                    type="button"
                    role="tab"
                    aria-selected={b === board}
                    onClick={() => setChoice(b)}
                    className={tab(b === board)}
                  >
                    {BOARD_LABEL[b]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ol className="flex flex-col">
            {list.slice(0, 10).map((g, i) => (
              <GifterRow key={g.userId} gifter={g} rank={i + 1} icon={Icon} />
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/**
 * Scrolls the gifters right to left in a loop (paused on hover). When they
 * all fit, it stands still instead.
 */
function Ticker({ gifters }: { gifters: Gifter[] }) {
  const viewport = useRef<HTMLSpanElement>(null);
  const track = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<{ track: number; viewport: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      if (track.current && viewport.current) setWidth({ track: track.current.scrollWidth, viewport: viewport.current.clientWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (viewport.current) observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [gifters]);

  const scrolls = width !== null && width.track > width.viewport;
  const items = (copy: number) =>
    gifters.map((g, i) => (
      <span key={`${copy}:${g.userId}`} className="flex shrink-0 items-center gap-1 pr-5 text-2xs">
        <span className={cn("font-bold tabular", MEDAL[i] ?? "text-fog")}>{i + 1}.</span>
        <span className="font-medium text-mist">{g.username}</span>
        <span className="font-semibold text-amber tabular">{g.quantity}</span>
      </span>
    ));

  return (
    <span
      ref={viewport}
      className="group/ticker min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12px,#000_calc(100%-12px),transparent)]"
    >
      <span
        data-decor-anim
        className={cn(
          "flex w-max",
          scrolls && "motion-safe:animate-[marquee_linear_infinite] group-hover/ticker:[animation-play-state:paused]",
        )}
        style={scrolls ? { animationDuration: `${width.track / PX_PER_SECOND}s` } : undefined}
      >
        <span ref={track} className="flex">
          {items(0)}
        </span>
        {scrolls && (
          <span className="flex" aria-hidden>
            {items(1)}
          </span>
        )}
      </span>
    </span>
  );
}

const GOAL_LABEL: Record<GoalType, string> = {
  get followers() {
    return t("Follower goal");
  },
  get subscriptions() {
    return t("Sub goal");
  },
  get kicks() {
    return t("KICKs goal");
  },
};
const GOAL_ICON: Record<GoalType, typeof Gift> = { followers: Heart, subscriptions: Star, kicks: Coins };
const goalEnd = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The streamer's active goals as thin progress bars, under the viewers and subs in the channel header. */
export function ChannelGoals({ slug }: { slug: string }) {
  const goals = useQuery({
    queryKey: ["channel-goals", slug],
    queryFn: () => getChannelGoals(slug),
    enabled: useSettled(slug, 4_500),
    // Kept current by the chat socket's goal events (useChat); the slow refetch covers events missed while it was down.
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  }).data;
  if (!goals?.length) return null;
  return (
    <div className="flex w-56 flex-col">
      {goals.map((goal) => {
        const Icon = GOAL_ICON[goal.type];
        const share = Math.min(1, goal.current / goal.target);
        return (
          <div
            key={goal.id}
            className="flex flex-col gap-1 py-0.5"
            title={goal.endsAt ? t("Ends {v1}", { v1: goalEnd.format(goal.endsAt) }) : undefined}
          >
            <div className="flex items-center gap-2 text-2xs">
              <Icon className="size-3 shrink-0 text-signal" />
              <span className="font-semibold text-mist">{GOAL_LABEL[goal.type]}</span>
              <span className="ml-auto font-semibold text-paper tabular">
                {goal.current.toLocaleString()} / {goal.target.toLocaleString()}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={GOAL_LABEL[goal.type]}
              aria-valuemin={0}
              aria-valuemax={goal.target}
              aria-valuenow={goal.current}
              className="h-1 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-signal transition-[width] duration-500 ease-out-quick"
                style={{ width: `${share * 100}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function GifterRow({ gifter, rank, icon: Icon }: { gifter: Gifter; rank: number; icon: typeof Gift }) {
  return (
    <li className="flex items-center gap-2 rounded-md px-1 py-1 text-xs">
      <span className={cn("w-5 text-right font-bold tabular", MEDAL[rank - 1] ?? "text-fog")}>{rank}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-paper">{gifter.username}</span>
      <span className="flex items-center gap-1 font-semibold text-amber tabular">
        <Icon className="size-3" />
        {gifter.quantity.toLocaleString()}
      </span>
    </li>
  );
}
