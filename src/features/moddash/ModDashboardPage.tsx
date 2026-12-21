import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { useLocation } from "wouter";
import { ChevronRight, Eraser, ExternalLink, EyeOff, LayoutDashboard } from "lucide-react";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { X } from "@/components/animate-ui/icons/x";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Select } from "@/components/Select";
import { searchKick, type SearchChannel } from "@/kick/unofficial/search";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { getBannedWords, getChatSettings, getStreamInfo, kickAvatar } from "@/kick/unofficial/modTools";
import { formatViewers } from "@/lib/format";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { useModeration } from "@/features/chat/useModeration";
import { useChannel } from "@/features/channel/useChannel";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { PlayerSlot } from "@/features/channel/ChannelPage";
import { EmbedPlayer } from "@/features/player/EmbedPlayer";
import { useSettings } from "@/features/settings/settings";
import { ActivityBody, ActivityFilter } from "./ActivityFeed";
import { ChannelSwitcher } from "./ChannelSwitcher";
import { ModActionsBody, ModActionsFilter } from "./ModActions";
import { RedemptionsBody } from "./Redemptions";
import { UnbanRequestsBody } from "./UnbanRequests";
import { StreamerStatsBody } from "./StreamerStats";
import { SplitHandle } from "./ResizeHandle";
import { WIDGET_MIN, minSize, widgetIds, type LayoutNode, type Side } from "./layoutTree";
import { WIDGETS, hideWidget, moveWidget, resetModDashLayout, showWidget, useModDashLayout, type WidgetId } from "./modDashLayout";
import { t } from "@/i18n";

const AI_MODERATION_URL = "https://dashboard.kick.com/channel/chat/message-moderation";

const FIELD =
  "h-8 min-w-0 flex-1 rounded-lg border border-seam bg-ink px-2.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line";

/** One block of the dashboard. It fills the share of space the layout gives it. In edit mode it is dragged by its title and can be hidden. */
function Widget({
  id,
  title,
  editing,
  bodyClassName,
  headerExtra,
  onDragStart,
  children,
}: {
  id: WidgetId;
  title: string;
  editing: boolean;
  bodyClassName?: string;
  /** Controls beside the title, before the hide button. */
  headerExtra?: ReactNode;
  onDragStart(id: WidgetId, event: ReactPointerEvent): void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      data-widget={id}
      style={{ minWidth: WIDGET_MIN[id].width, minHeight: WIDGET_MIN[id].height }}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-graphite ring-1 ring-white/[0.05]",
        editing && "outline outline-dashed outline-seam-strong",
      )}
    >
      <header
        onPointerDown={editing ? (event) => onDragStart(id, event) : undefined}
        title={editing ? t("Drag to move") : undefined}
        className={cn(
          "flex h-10 shrink-0 items-center justify-between gap-2 border-b border-seam px-3.5",
          editing && "cursor-grab touch-none select-none active:cursor-grabbing",
        )}
      >
        <h2 className="truncate text-[0.8125rem] font-semibold tracking-[-0.01em] text-paper">{t(title)}</h2>
        <div className="flex shrink-0 items-center gap-1">
          {headerExtra}
          {editing && (
            <button
              type="button"
              onClick={() => hideWidget(id)}
              aria-label={t("Hide {title}", { title: title })}
              title={t("Hide this widget")}
              className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-alert"
            >
              <EyeOff className="size-3.5" />
            </button>
          )}
        </div>
      </header>
      <div className={cn("min-h-0 flex-1 overflow-y-auto", bodyClassName)}>{children}</div>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5">
      <span className="truncate text-sm font-semibold tabular text-paper">{children}</span>
      <span className="truncate text-2xs text-fog">{t(label)}</span>
    </div>
  );
}

function SessionWidget({ slug }: { slug: string }) {
  const { channel } = useChannel(slug);
  const web = useWebChannel(slug).data;
  const live = channel.data?.live ?? null;
  const followers = web?.about.followers ?? null;
  const subs = channel.data?.subscribers ?? null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] divide-x divide-seam">
      <Stat label={t("Status")}>
        {live ? (
          <LivePill />
        ) : (
          <span className="rounded-[4px] bg-paper px-1.5 py-0.5 text-[0.625rem] font-bold text-ink">{t("OFFLINE")}</span>
        )}
      </Stat>
      <Stat label={t("Viewers")}>{live ? formatViewers(live.viewers) : "–"}</Stat>
      <Stat label={t("Followers")}>{followers === null ? "–" : formatViewers(followers)}</Stat>
      <Stat label={t("Subscribers")}>{subs === null ? "–" : formatViewers(subs)}</Stat>
      <Stat label={t("Live time")}>{live?.startedAt ? <Uptime startedAt={live.startedAt} className="text-sm text-paper" /> : "–"}</Stat>
    </div>
  );
}

function PreviewWidget({ slug }: { slug: string }) {
  const { channel } = useChannel(slug);
  const web = useWebChannel(slug).data;
  const info = useQuery({ queryKey: ["stream-info", slug], queryFn: () => getStreamInfo(slug), staleTime: 30_000 }).data;
  const live = channel.data?.live ?? null;
  const autoplay = useSettings((s) => s.autoplay);
  const embedPlayer = useSettings((s) => s.embedPlayer);
  // Offline: the channel's own offline banner, else the category's banner behind the notice, so it is never a black box.
  const offlineBanner = kickAvatar(web?.about.offlineBannerUrl) ?? info?.category?.bannerUrl ?? null;
  return (
    <div className="relative size-full min-h-40 bg-black">
      {live ? (
        // The app's own player, with its controls, docked here as on the channel page; leaving hands it to the mini player.
        embedPlayer ? (
          <EmbedPlayer slug={slug} autoplay={autoplay} />
        ) : (
          <PlayerSlot slug={slug} />
        )
      ) : (
        <>
          {offlineBanner && (
            <img
              src={offlineBanner}
              alt=""
              referrerPolicy="no-referrer"
              draggable={false}
              className={cn("absolute inset-0 size-full object-cover", !web?.about.offlineBannerUrl && "scale-110 opacity-40 blur-md")}
            />
          )}
          <div className="absolute inset-0 grid place-items-center text-sm font-semibold text-paper">
            <span className="flex items-center gap-2 rounded-lg bg-black/60 px-3 py-1.5 ring-1 ring-white/10">
              <span className="rounded-[4px] bg-paper px-1.5 py-0.5 text-[0.625rem] font-bold text-ink">{t("OFFLINE")}</span>
              {channel.data?.slug ?? slug} {t("is offline")}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function InfoWidget({ slug }: { slug: string }) {
  const { channel } = useChannel(slug);
  const moderation = useModeration(slug);
  const queryClient = useQueryClient();
  const info = useQuery({ queryKey: ["stream-info", slug], queryFn: () => getStreamInfo(slug), staleTime: 30_000 }).data;
  const live = channel.data?.live ?? null;
  const [draft, setDraft] = useState<string | null>(null);
  const title = info?.title ?? channel.data?.title ?? "";
  const category = info?.category ?? null;
  return (
    <div className="flex gap-3 p-3.5 text-xs">
      {category?.bannerUrl && (
        <img
          src={category.bannerUrl}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          className="h-[4.5rem] w-[3.375rem] shrink-0 rounded-lg object-cover ring-1 ring-white/10"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {draft === null ? (
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 text-[0.8125rem] font-semibold break-words text-paper">{title || t("No title")}</p>
            {moderation.can && (
              <Button
                size="sm"
                disabled={!live}
                title={live ? t("Change the stream title") : t("The channel has to be live to change its title")}
                onClick={() => setDraft(title)}
              >
                {t("Edit")}
              </Button>
            )}
          </div>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const next = draft.trim();
              setDraft(null);
              if (next)
                void moderation.runCommand(`/title ${next}`).then(() => queryClient.invalidateQueries({ queryKey: ["stream-info", slug] }));
            }}
          >
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label={t("Stream title")}
              maxLength={100}
              className={FIELD}
            />
            <Button size="sm" variant="primary" type="submit">
              {t("Save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t("Cancel")}
            </Button>
          </form>
        )}
        <p className="text-mist">{category?.name ?? channel.data?.category?.name ?? t("No category")}</p>
        <div className="flex flex-wrap gap-1.5">
          {info?.language && <Chip>{info.language}</Chip>}
          {info?.mature && <Chip>18+</Chip>}
          {info?.tags.map((tag) => (
            <Chip key={tag}>{tag}</Chip>
          ))}
        </div>
      </div>
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-raised px-1.5 py-0.5 text-2xs text-mist ring-1 ring-seam-strong">{children}</span>;
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(next: boolean): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex h-9 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-xs text-paper transition-colors hover:bg-hover"
    >
      {t(label)}
      <span className={cn("relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors", on ? "bg-signal" : "bg-seam-strong")}>
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3.5 rounded-full transition-transform",
            on ? "translate-x-3 bg-signal-ink" : "bg-mist",
          )}
        />
      </span>
    </button>
  );
}

const FOLLOW_MINUTES = [0, 5, 10, 30, 60, 1_440, 10_080].map((value) => ({
  value,
  label:
    value === 0
      ? t("Any follower")
      : value < 60
        ? t("{value} min", { value: value })
        : value < 1_440
          ? `${value / 60} h`
          : `${value / 1_440} d`,
}));
const SLOW_SECONDS = [3, 5, 10, 15, 30, 60, 120].map((value) => ({
  value,
  label: value < 60 ? `${value} s` : t("{v1} min", { v1: value / 60 }),
}));

/** A switch with a choice of length beside it; picking another length while it is on applies at once. */
function PickToggle({
  label,
  on,
  pick,
  options,
  onChange,
}: {
  label: string;
  on: boolean;
  pick: number;
  options: readonly { value: number; label: string }[];
  onChange(on: boolean, pick: number): void;
}) {
  return (
    <div className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-xs text-paper">
      <span className="min-w-0 flex-1 truncate">{t(label)}</span>
      <Select
        value={pick}
        options={options}
        label={t("{label}: length", { label: label })}
        onChange={(next) => onChange(on, next)}
        className="w-28"
      />
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on, pick)}
        className={cn("relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors", on ? "bg-signal" : "bg-seam-strong")}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3.5 rounded-full transition-transform",
            on ? "translate-x-3 bg-signal-ink" : "bg-mist",
          )}
        />
      </button>
    </div>
  );
}

function Section({ children }: { children: ReactNode }) {
  return <h3 className="px-2.5 pt-3 pb-1 text-2xs font-semibold tracking-[0.06em] text-fog uppercase">{children}</h3>;
}

/** Raid: only the broadcaster sees it. It takes a channel name and asks once more before sending the viewers away. */
function RaidRow({ slug }: { slug: string }) {
  const moderation = useModeration(slug);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<SearchChannel | null>(null);
  const [confirming, setConfirming] = useState(false);
  const term = useDebounced(query.trim(), 250);
  const search = useQuery({
    queryKey: ["raid-search", term],
    queryFn: () => searchKick(term),
    enabled: term.length >= 2 && chosen === null,
    staleTime: 30_000,
  });
  // Not the channel itself: it can't raid itself.
  const found = (search.data?.channels ?? []).filter((c) => c.slug !== slug.toLowerCase()).slice(0, 5);
  // Kick's command takes the display name; the slug is only the fallback for a name with characters Kick's validator would refuse.
  const raidName = chosen ? (/^[\w-]{1,40}$/.test(chosen.username) ? chosen.username : chosen.slug) : "";

  if (chosen) {
    return (
      <div className="flex flex-col gap-1.5 p-1.5">
        <div className="flex items-center gap-2 rounded-lg bg-ink/60 px-2.5 py-1.5">
          <Avatar src={chosen.avatarUrl} name={chosen.username} size={22} live={chosen.live} />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-paper">{chosen.username}</span>
          <button
            type="button"
            onClick={() => {
              setChosen(null);
              setConfirming(false);
            }}
            aria-label={t("Choose another channel")}
            className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <Button
          size="sm"
          variant={confirming ? "primary" : "secondary"}
          onClick={() => {
            if (!confirming) return setConfirming(true);
            setConfirming(false);
            void moderation.raid(raidName).then((done) => {
              if (done) {
                setChosen(null);
                setQuery("");
              }
            });
          }}
        >
          {confirming ? t("Raid {username} now", { username: chosen.username }) : t("Raid")}
        </Button>
        {confirming && (
          <p className="text-2xs text-fog">
            {t("Your viewers will be sent to")} {chosen.username}
            {t(". Click again to confirm.")}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 p-1.5">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("Search a channel to raid")}
        aria-label={t("Search a channel to raid")}
        maxLength={100}
        className={cn(FIELD, "flex-none")}
      />
      {term.length >= 2 && (
        <ul className="flex flex-col">
          {search.isPending ? (
            <li className="px-2.5 py-2 text-xs text-fog">{t("Searching…")}</li>
          ) : found.length === 0 ? (
            <li className="px-2.5 py-2 text-xs text-fog">{t("No channel found.")}</li>
          ) : (
            found.map((c) => (
              <li key={c.slug}>
                <button
                  type="button"
                  onClick={() => setChosen(c)}
                  className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs text-paper transition-colors hover:bg-hover"
                >
                  <Avatar src={c.avatarUrl} name={c.username} size={22} live={c.live} />
                  <span className="min-w-0 flex-1 truncate">{c.username}</span>
                  {c.live && <LivePill />}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

const AGE_SECONDS = [300, 600, 1_800, 3_600, 86_400, 604_800].map((value) => ({
  value,
  label: value < 3_600 ? t("{v1} min", { v1: value / 60 }) : value < 86_400 ? `${value / 3_600} h` : `${value / 86_400} d`,
}));

/** The banned words: add one, remove one. */
function BannedWordsView({ slug, onBack }: { slug: string; onBack(): void }) {
  const moderation = useModeration(slug);
  const queryClient = useQueryClient();
  const channelId = moderation.channelId;
  const words = useQuery({
    queryKey: ["banned-words", channelId],
    queryFn: () => getBannedWords(channelId as number),
    enabled: channelId !== null,
    staleTime: 15_000,
  });
  const [draft, setDraft] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["banned-words", channelId] });
  const word = draft.trim();
  return (
    <div className="flex flex-col gap-2 p-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-mist transition-colors hover:text-paper"
      >
        <ArrowLeft animateOnHover className="size-3.5" />
        {t("Back")}
      </button>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!word) return;
          void moderation.addBannedWord(word).then((done) => {
            if (!done) return;
            setDraft("");
            refresh();
          });
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("Add a banned word")}
          aria-label={t("Banned word")}
          maxLength={100}
          className={FIELD}
        />
        <Button size="sm" variant="primary" type="submit" disabled={!word}>
          {t("Add")}
        </Button>
      </form>
      {words.isPending ? (
        <p className="py-3 text-center text-xs text-fog">{t("Loading…")}</p>
      ) : words.error ? (
        <p role="alert" className="text-xs text-alert">
          {describeError(words.error)}
        </p>
      ) : (words.data ?? []).length === 0 ? (
        <p className="py-3 text-center text-xs text-fog">{t("No banned words.")}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {(words.data ?? []).map((w) => (
            <li key={w} className="flex items-center gap-2 rounded-lg bg-ink/60 px-2.5 py-1.5">
              <span className="min-w-0 flex-1 truncate text-xs text-paper">{w}</span>
              <button
                type="button"
                onClick={() => void moderation.removeBannedWord(w).then((done) => done && refresh())}
                aria-label={t("Remove {w}", { w: w })}
                className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-alert"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ActionsWidget({ slug }: { slug: string }) {
  const moderation = useModeration(slug);
  const web = useWebChannel(slug).data;
  const rules = web?.chatRules;
  const [view, setView] = useState<"main" | "words">("main");
  const [confirmClear, setConfirmClear] = useState(false);
  // What Kick says now, when its reply could be read; the channel lookup is cached and never carries the emotes-only or account-age rule.
  const saved = useQuery({
    queryKey: ["chat-settings", moderation.channelId],
    queryFn: () => getChatSettings(moderation.channelId as number),
    enabled: moderation.channelId !== null && moderation.can,
    staleTime: 15_000,
  }).data;
  // What Kick accepted from these switches, which comes before either source above.
  const [set, setSet] = useState<{ followers?: boolean; subs?: boolean; emotes?: boolean; slow?: boolean; age?: boolean; views?: boolean }>(
    {},
  );
  const [followMinutes, setFollowMinutes] = useState(0);
  const [slowPick, setSlowPick] = useState(5);
  const [agePick, setAgePick] = useState<number | null>(null);
  const flip = async (
    key: keyof typeof set,
    mode: "followonly" | "subonly" | "emoteonly" | "slow",
    on: boolean,
    value: number | null = null,
  ) => {
    if (await moderation.setMode(mode, on, value)) setSet((s) => ({ ...s, [key]: on }));
  };
  if (!moderation.can)
    return (
      <p className="p-4 text-xs text-fog">
        {t("Moderator tools need a moderator or broadcaster role in this channel and the kick.com sign-in.")}
      </p>
    );
  if (view === "words") return <BannedWordsView slug={slug} onBack={() => setView("main")} />;
  const followers = set.followers ?? saved?.followersOnly ?? rules?.followersOnly != null;
  const subs = set.subs ?? saved?.subscribersOnly ?? rules?.subscribersOnly ?? false;
  const emotes = set.emotes ?? saved?.emotesOnly ?? false;
  const slowSeconds = rules?.slowModeSeconds ?? null;
  const slow = set.slow ?? saved?.slowMode ?? slowSeconds !== null;
  const ageOn = set.age ?? saved?.accountAge?.enabled ?? false;
  const savedAge = saved?.accountAge?.seconds;
  const ageSeconds = agePick ?? (AGE_SECONDS.some((o) => o.value === savedAge) ? (savedAge as number) : 3_600);
  const viewsShown = set.views ?? web?.showViewCount ?? true;
  return (
    <div className="flex flex-col p-1.5">
      <div className="p-1.5">
        <Button
          size="sm"
          className="w-full text-alert"
          onClick={() => {
            if (!confirmClear) return setConfirmClear(true);
            setConfirmClear(false);
            void moderation.clear();
          }}
          onBlur={() => setConfirmClear(false)}
        >
          <Eraser className="size-3.5" />
          {confirmClear ? t("Click again to clear the chat") : t("Clear chat")}
        </Button>
      </div>
      <Section>{t("Chat access")}</Section>
      <PickToggle
        label={t("Account age")}
        on={ageOn}
        pick={ageSeconds}
        options={AGE_SECONDS}
        onChange={(on, pick) => {
          setAgePick(pick);
          if (on || ageOn) void moderation.setAccountAge(on, pick).then((done) => done && setSet((s) => ({ ...s, age: on })));
        }}
      />
      <PickToggle
        label={t("Followers only")}
        on={followers}
        pick={followMinutes}
        options={FOLLOW_MINUTES}
        onChange={(on, pick) => {
          setFollowMinutes(pick);
          if (on || followers) void flip("followers", "followonly", on, pick);
        }}
      />
      <Toggle label={t("Subscribers only")} on={subs} onChange={(on) => void flip("subs", "subonly", on)} />
      <Section>{t("Chat options")}</Section>
      <Toggle label={t("Emotes only")} on={emotes} onChange={(on) => void flip("emotes", "emoteonly", on)} />
      <PickToggle
        label={t("Slow mode")}
        on={slow}
        pick={slowPick}
        options={SLOW_SECONDS}
        onChange={(on, pick) => {
          setSlowPick(pick);
          if (on || slow) void flip("slow", "slow", on, on ? pick : null);
        }}
      />
      <button
        type="button"
        onClick={() => setView("words")}
        className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs text-paper transition-colors hover:bg-hover"
      >
        {t("Banned words")}
        <ChevronRight className="size-3.5 text-fog" />
      </button>
      <button
        type="button"
        onClick={() => void openExternal(AI_MODERATION_URL)}
        className="flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-xs text-paper transition-colors hover:bg-hover"
      >
        {t("AI chat moderation")}
        <ExternalLink className="size-3.5 text-fog" />
      </button>
      {moderation.iAmBroadcaster && (
        <>
          <Section>{t("Channel options")}</Section>
          <Toggle
            label={t("Show view count")}
            on={viewsShown}
            onChange={(on) => void moderation.setViewCount(on).then((done) => done && setSet((s) => ({ ...s, views: on })))}
          />
          <RaidRow slug={slug} />
        </>
      )}
    </div>
  );
}

/** Where in a widget a drop lands: the nearest of its four edges to the pointer. */
function sideOf(rect: DOMRect, x: number, y: number): Side {
  const dx = (x - (rect.left + rect.width / 2)) / rect.width;
  const dy = (y - (rect.top + rect.height / 2)) / rect.height;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "top" : "bottom";
}

/** The half of a widget the dragged one would take. */
function dropStyle(rect: DOMRect, side: Side): CSSProperties {
  const halfW = rect.width / 2;
  const halfH = rect.height / 2;
  if (side === "left") return { left: rect.left, top: rect.top, width: halfW, height: rect.height };
  if (side === "right") return { left: rect.left + halfW, top: rect.top, width: halfW, height: rect.height };
  if (side === "top") return { left: rect.left, top: rect.top, width: rect.width, height: halfH };
  return { left: rect.left, top: rect.top + halfH, width: rect.width, height: halfH };
}

interface DragState {
  id: WidgetId;
  x: number;
  y: number;
  target: { id: WidgetId; side: Side; rect: DOMRect } | null;
}

const titleOf = (id: WidgetId): string => WIDGETS.find((w) => w.id === id)?.title ?? id;

const keyOf = (node: LayoutNode): string => (node.kind === "widget" ? node.id : `split:${widgetIds(node).join(",")}`);

/** The layout on screen: a split lays its children out with a bar between neighbours, a leaf is one widget. */
function LayoutView({ node, path, render }: { node: LayoutNode; path: readonly number[]; render(id: WidgetId): ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  if (node.kind === "widget") return <>{render(node.id)}</>;
  return (
    <div
      ref={ref}
      // Never smaller than its widgets need: a window too small for the layout scrolls instead of letting them overlap.
      style={{ minWidth: minSize(node, "width"), minHeight: minSize(node, "height") }}
      className={cn("flex min-h-0 min-w-0 flex-1", node.dir === "row" ? "flex-row" : "flex-col")}
    >
      {node.children.map((c, i) => (
        <Fragment key={keyOf(c.node)}>
          {i > 0 && (
            <SplitHandle
              dir={node.dir}
              path={path}
              index={i - 1}
              containerRef={ref}
              label={t("Resize between {v1} and {v2}", {
                v1:
                  widgetIds(node.children[i - 1]?.node ?? null).length > 1
                    ? "the widgets"
                    : titleOf(widgetIds(node.children[i - 1]?.node ?? null)[0] as WidgetId),
                v2: widgetIds(c.node).length > 1 ? "the widgets" : titleOf(widgetIds(c.node)[0] as WidgetId),
              })}
            />
          )}
          <div
            style={{ flex: `${c.weight} 1 0%`, minWidth: minSize(c.node, "width"), minHeight: minSize(c.node, "height") }}
            className="flex min-h-0 min-w-0"
          >
            <LayoutView node={c.node} path={[...path, i]} render={render} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

/**
 * The moderator dashboard: kick.com's classic layout to start with, and the moderator's own from there. In Edit layout a widget is
 * dragged by its title onto the edge of another one, the bars between widgets resize them, and any widget can be hidden and brought back.
 */
export function ModDashboardPage({ slug }: { slug: string }) {
  const [, navigate] = useLocation();
  const { identity } = useChannel(slug);
  const moderation = useModeration(slug);
  const layout = useModDashLayout((s) => s.layout);
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const shown = widgetIds(layout);
  const hiddenWidgets = WIDGETS.filter((w) => !shown.includes(w.id));

  const startDrag = (id: WidgetId, event: ReactPointerEvent) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button, input, a")) return;
    event.preventDefault();
    let target: DragState["target"] = null;
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      setDrag(null);
    };
    const onMove = (e: PointerEvent) => {
      const over = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map((n) => n.closest<HTMLElement>("[data-widget]"))
        .find((n) => n !== null && n.dataset.widget !== id);
      const rect = over?.getBoundingClientRect();
      target = over && rect ? { id: over.dataset.widget as WidgetId, side: sideOf(rect, e.clientX, e.clientY), rect } : null;
      setDrag({ id, x: e.clientX, y: e.clientY, target });
    };
    const onUp = () => {
      const drop = target;
      stop();
      if (drop) moveWidget(id, drop.id, drop.side);
    };
    const onCancel = () => stop();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stop();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    setDrag({ id, x: event.clientX, y: event.clientY, target: null });
  };

  const render = (id: WidgetId): ReactNode => {
    const common = { id, title: titleOf(id), editing, onDragStart: startDrag };
    switch (id) {
      case "session":
        return (
          <Widget {...common} bodyClassName="overflow-hidden">
            <SessionWidget slug={slug} />
          </Widget>
        );
      case "preview":
        return (
          <Widget {...common} bodyClassName="overflow-hidden">
            <PreviewWidget slug={slug} />
          </Widget>
        );
      case "activity":
        return (
          <Widget {...common} headerExtra={<ActivityFilter />}>
            <ActivityBody slug={slug} />
          </Widget>
        );
      case "modactions":
        return (
          <Widget {...common} headerExtra={<ModActionsFilter />}>
            <ModActionsBody slug={slug} />
          </Widget>
        );
      case "redemptions":
        return (
          <Widget {...common}>
            <RedemptionsBody slug={slug} />
          </Widget>
        );
      case "unbans":
        return (
          <Widget {...common}>
            <UnbanRequestsBody slug={slug} />
          </Widget>
        );
      case "stats":
        return (
          <Widget {...common}>
            <StreamerStatsBody slug={slug} />
          </Widget>
        );
      case "chat":
        return (
          <Widget {...common} bodyClassName="overflow-hidden">
            <ChatPanel slug={slug} identity={identity} plain />
          </Widget>
        );
      case "info":
        return (
          <Widget {...common}>
            <InfoWidget slug={slug} />
          </Widget>
        );
      case "actions":
        return (
          <Widget {...common}>
            <ActionsWidget slug={slug} />
          </Widget>
        );
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex h-9 shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(`/c/${slug}`)}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-mist transition-colors hover:bg-hover hover:text-paper"
        >
          <ArrowLeft animateOnHover className="size-3.5" />
          {t("Back to the stream")}
        </button>
        <h1 className="flex min-w-0 items-center gap-2 text-[0.8125rem] font-semibold text-paper">
          <LayoutDashboard className="size-4 shrink-0 text-signal" />
          <span className="shrink-0">{t("Moderator dashboard")}</span>
          <ChannelSwitcher slug={slug} />
        </h1>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          {editing && (
            <>
              <span className="hidden truncate text-2xs text-fog xl:inline">
                {t("Drag a widget by its title to move it, drag the bars between widgets to resize.")}
              </span>
              {hiddenWidgets.map((w) => (
                <Button key={w.id} size="sm" variant="ghost" onClick={() => showWidget(w.id)}>
                  + {w.title}
                </Button>
              ))}
              <Button size="sm" variant="ghost" onClick={resetModDashLayout} title={t("Put every widget back where the dashboard starts")}>
                {t("Reset layout")}
              </Button>
            </>
          )}
          <Button size="sm" variant={editing ? "primary" : "secondary"} onClick={() => setEditing(!editing)}>
            {editing ? t("Done") : t("Edit layout")}
          </Button>
        </div>
      </div>
      {!moderation.can && (
        <p className="shrink-0 rounded-lg bg-raised px-3 py-2 text-xs text-fog">
          {t(
            "You need a moderator or broadcaster role in this channel, and to be signed in to kick.com, to use the moderation tools here.",
          )}
        </p>
      )}
      <div className="flex min-h-0 flex-1 overflow-auto">
        {layout ? (
          <LayoutView node={layout} path={[]} render={render} />
        ) : (
          <p className="m-auto text-xs text-fog">{t("Every widget is hidden. Choose Edit layout to bring them back.")}</p>
        )}
      </div>
      {drag?.target && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-2xl bg-signal/15 ring-2 ring-signal"
          style={dropStyle(drag.target.rect, drag.target.side)}
        />
      )}
      {/* In <body>: the page is cut around the mini player's native video while mpv plays (videoHole.ts), which would confine
          the dragged widget's name under the title bar. */}
      {drag &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-50 rounded-lg bg-raised px-2.5 py-1 text-xs font-semibold text-paper shadow-[var(--shadow-pop)] ring-1 ring-signal"
            style={{ left: drag.x + 12, top: drag.y + 12 }}
          >
            {titleOf(drag.id)}
          </div>,
          document.body,
        )}
    </div>
  );
}
