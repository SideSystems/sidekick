import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, Gift, LayoutDashboard } from "lucide-react";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Check } from "@/components/animate-ui/icons/check";
import { Lock } from "@/components/animate-ui/icons/lock";
import { Pause } from "@/components/animate-ui/icons/pause";
import { X } from "@/components/animate-ui/icons/x";
import { cn } from "@/lib/cn";
import { BlerpButton } from "./BlerpButton";
import { formatViewers } from "@/lib/format";
import { describeError, toKickError } from "@/kick/errors";
import { getChannelPoints, getChannelRewards, redeemReward, type ChannelReward } from "@/kick/unofficial/channelPoints";
import { useSettled } from "@/hooks/useSettled";
import { getPrediction } from "@/kick/unofficial/prediction";
import type { ChatPrediction } from "@/kick/types";
import { useKickSession } from "@/features/auth/kickSession";
import { useSession } from "@/features/auth/session";
import type { ChatBuffer } from "./chatBuffer";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { KicksButton } from "./KicksButton";
import { MentionsButton } from "./MentionsButton";
import { ChatText } from "./ChatLinks";
import { useLiveChat } from "./liveChat";
import { setPointsPanelView, usePointsPanel, type PointsPanelView } from "./pointsPanel";
import { PredictionView, usePrediction } from "./PredictionBanner";
import { t } from "@/i18n";

const POINTS_REFRESH_MS = 2 * 60_000;
/** Kick pushes no event when a reward is unlocked, paused or changed, so the list is re-read while open; when closed it refreshes on open or on chat redemptions. */
const REWARDS_OPEN_REFRESH_MS = 20_000;
const REWARDS_IDLE_REFRESH_MS = 5 * 60_000;
/** Slightly after the first secondary wave (3.5 s) so kick.com requests don't fire all at once. */
const POINTS_SETTLE_MS = 4_000;

/**
 * Under the message box, like on kick.com: your channel-points balance, and
 * the rewards it buys (opens upward). Picking a reward shows its details,
 * asks for input when the reward needs it, and redeems.
 */
export function ChannelPointsBar({ slug, onDashboard }: { slug: string; onDashboard?: () => void }) {
  const session = useKickSession((s) => s.status);
  const stayed = useSettled(slug, POINTS_SETTLE_MS);
  const points = useQuery({
    queryKey: ["channel-points", slug],
    queryFn: () => getChannelPoints(slug),
    enabled: stayed && session === "connected",
    staleTime: 60_000,
    refetchInterval: POINTS_REFRESH_MS,
  });
  const open = usePointsPanel((s) => s.open);
  const view = usePointsPanel((s) => s.view);
  const setOpen = (next: boolean) => usePointsPanel.setState({ open: next });
  const rewards = useQuery({
    queryKey: ["channel-rewards", slug],
    queryFn: () => getChannelRewards(slug),
    enabled: stayed,
    staleTime: 30_000,
    // 412 (CHANNEL_POINTS_DISABLED) means the broadcaster turned points off; stop polling it.
    refetchInterval: (query) => {
      const err = query.state.error ? toKickError(query.state.error) : null;
      if (err?.kind === "http" && err.status === 412) return false;
      return open ? REWARDS_OPEN_REFRESH_MS : REWARDS_IDLE_REFRESH_MS;
    },
  });
  const queryClient = useQueryClient();
  const buffer = useLiveChat((s) => s.buffer);
  const prediction = usePrediction(buffer);
  // The channel's latest prediction, ended or not: read when the panel opens, shown only in the panel.
  const latest = useQuery({ queryKey: ["prediction-latest", slug], queryFn: () => getPrediction(slug), enabled: open, staleTime: 0 });
  const history = latest.data ?? null;
  const myName = useSession((s) => s.user?.name.toLowerCase() ?? null);
  const channelId = useWebChannel(slug).data?.channelId ?? null;

  // Opening the list shows the current state, like kick.com does.
  useEffect(() => {
    if (open) {
      void rewards.refetch();
      void points.refetch();
    }
    // Only the opening matters.
  }, [open]);

  // A redemption in chat can use up a reward's limit or start its cooldown: re-read the list.
  // One of ours also changed the balance.
  useEffect(() => {
    if (!buffer) return;
    let lastSeen: string | null = null;
    return buffer.subscribe(() => {
      const last = buffer.getSnapshot().messages.at(-1);
      if (!last?.reward || last.id === lastSeen) return;
      lastSeen = last.id;
      void queryClient.invalidateQueries({ queryKey: ["channel-rewards", slug] });
      if (last.sender.username.toLowerCase() === myName) void queryClient.invalidateQueries({ queryKey: ["channel-points", slug] });
    });
  }, [buffer, slug, myName, queryClient]);
  // A prediction that is settled pays out (or pays back) at once: read the balance now, and again a moment later in case Kick is
  // still crediting, instead of waiting for the next regular read or for the panel to be opened.
  const settled =
    prediction && (prediction.state === "RESOLVED" || prediction.state === "CANCELLED") ? `${prediction.id}:${prediction.state}` : null;
  useEffect(() => {
    if (!settled) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["channel-points", slug] });
    refresh();
    const again = setTimeout(refresh, 3_000);
    return () => clearTimeout(again);
  }, [settled, slug, queryClient]);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (session !== "connected") return null;
  const balance = points.data;
  const list = rewards.data ?? [];

  return (
    <div ref={rootRef} className="relative flex items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        {balance !== undefined && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            title={t("{v1} channel points", { v1: balance.toLocaleString() })}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors",
              open ? "bg-signal-soft text-signal" : "text-mist hover:bg-hover hover:text-paper",
            )}
          >
            <Coins className="size-4 text-signal" />
            <span className="tabular">{formatViewers(balance)}</span>
            {list.length > 0 && (
              <span className="font-normal whitespace-nowrap text-fog">
                · {list.length} {list.length === 1 ? t("reward") : t("rewards")}
              </span>
            )}
            {prediction && prediction.state === "ACTIVE" && (
              <span className="flex items-center gap-1 font-normal text-fog">
                ·{" "}
                <span
                  data-decor-anim
                  className="size-1.5 rounded-full bg-signal motion-safe:animate-[signal-pulse_2s_ease-in-out_infinite]"
                />
                {t("Prediction")}
              </span>
            )}
          </button>
        )}
        <MentionsButton me={myName} />
      </div>
      <div className="flex items-center gap-1">
        <BlerpButton slug={slug} />
        {onDashboard && (
          <button
            type="button"
            onClick={onDashboard}
            aria-label={t("Moderator dashboard")}
            title={t("Open the moderator dashboard")}
            className="flex h-7 shrink-0 items-center rounded-md px-2 text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
          >
            <LayoutDashboard className="size-4 text-signal" />
          </button>
        )}
        <KicksButton channelId={channelId} slug={slug} disabled={false} />
      </div>
      {open && balance !== undefined && (
        <RewardsPanel
          slug={slug}
          balance={balance}
          rewards={list}
          loading={rewards.isPending}
          buffer={buffer}
          // A prediction that has gone leaves only the rewards.
          view={prediction || history ? view : "rewards"}
          hasPrediction={prediction !== null || history !== null}
          history={history}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function RewardsPanel({
  slug,
  balance,
  rewards,
  loading,
  buffer,
  view,
  hasPrediction,
  history,
  onClose,
}: {
  slug: string;
  balance: number;
  rewards: ChannelReward[];
  loading: boolean;
  buffer: ChatBuffer | null;
  view: PointsPanelView;
  hasPrediction: boolean;
  /** The channel's latest prediction when none is running: its result, read-only. */
  history: ChatPrediction | null;
  onClose(): void;
}) {
  const [picked, setSelected] = useState<ChannelReward | null>(null);
  // The list is re-read while the panel is open: show its fresh copy of the reward, so an unpaused reward unlocks without reopening it.
  const selected = picked && (rewards.find((r) => r.id === picked.id) ?? picked);
  const showPrediction = view === "prediction" && hasPrediction && buffer !== null;
  return (
    <div className="absolute bottom-full left-0 z-30 mb-2 flex max-h-[min(440px,60vh)] w-full flex-col overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]">
      <div className="flex items-center gap-2 border-b border-seam px-3 py-2.5">
        {selected && (
          <button
            type="button"
            onClick={() => setSelected(null)}
            aria-label={t("Back")}
            className="-ml-1 rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <ArrowLeft animateOnHover animateOnTap className="size-4" />
          </button>
        )}
        {hasPrediction && !selected ? (
          <div role="tablist" aria-label={t("Points")} className="flex flex-1 gap-1">
            {(["rewards", "prediction"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={(tab === "prediction") === showPrediction}
                onClick={() => setPointsPanelView(tab)}
                className={cn(
                  "h-7 rounded-md px-2.5 text-xs font-semibold transition-colors",
                  (tab === "prediction") === showPrediction ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
                )}
              >
                {tab === "rewards" ? t("Rewards") : t("Prediction")}
              </button>
            ))}
          </div>
        ) : (
          <p className="flex-1 text-[0.8125rem] font-semibold text-paper">{selected ? selected.title : t("Rewards")}</p>
        )}
        <span className="flex items-center gap-1 text-xs font-semibold text-signal tabular">
          <Coins className="size-3.5" />
          {balance.toLocaleString()}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          className="-mr-1 rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
        >
          <X animateOnHover animateOnTap className="size-4" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto p-2.5">
        {showPrediction && buffer ? (
          <PredictionView buffer={buffer} slug={slug} history={history} />
        ) : selected ? (
          <RedeemView slug={slug} reward={selected} balance={balance} onDone={() => setSelected(null)} />
        ) : loading ? (
          <p className="py-6 text-center text-xs text-fog">{t("Loading rewards…")}</p>
        ) : rewards.length === 0 ? (
          <p className="py-6 text-center text-xs text-fog">
            {t("This channel has no rewards yet. Your points still count up while you watch.")}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {rewards.map((reward) => (
              <RewardCard key={reward.id} reward={reward} balance={balance} onClick={() => setSelected(reward)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** A reward: its colour as a header with a glyph, the title, the price and, while you can't afford it, how far along you are. */
function RewardCard({ reward, balance, onClick }: { reward: ChannelReward; balance: number; onClick(): void }) {
  const color = reward.color ?? "#53fc18";
  const affordable = balance >= reward.cost;
  const unavailable = reward.paused;
  const progress = Math.min(100, Math.round((balance / Math.max(1, reward.cost)) * 100));
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex min-w-0 flex-col overflow-hidden rounded-xl bg-raised text-left ring-1 ring-white/[0.07] transition-[transform,translate,scale,box-shadow,opacity] duration-150 hover:-translate-y-0.5 hover:ring-white/20 active:translate-y-0",
        (unavailable || !affordable) && "opacity-85 hover:opacity-100",
      )}
    >
      <span
        className="relative flex h-[68px] items-center justify-center"
        style={{
          background: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 50%, #000))`,
          filter: unavailable ? "grayscale(0.7)" : undefined,
        }}
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-black/25 text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)] backdrop-blur-sm transition-transform duration-150 group-hover:scale-110">
          <Gift className="size-5 drop-shadow" />
        </span>
        {(unavailable || !affordable) && (
          <span
            className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-black/50 text-white"
            title={unavailable ? t("Paused") : t("Not enough points")}
          >
            {unavailable ? (
              <Pause animateOnHover animateOnTap className="size-3" />
            ) : (
              <Lock animateOnHover animateOnTap className="size-3" />
            )}
          </span>
        )}
      </span>
      <span className="flex min-h-[3.75rem] flex-1 flex-col gap-1 px-2.5 py-2">
        <span className={cn("line-clamp-2 text-xs leading-snug font-semibold", unavailable ? "text-fog" : "text-paper")}>
          {reward.title}
        </span>
        <span
          className={cn(
            "mt-auto flex items-center gap-1 text-xs font-bold tabular",
            affordable && !unavailable ? "text-signal" : "text-mist",
          )}
        >
          <Coins className="size-3.5" />
          {formatViewers(reward.cost)}
        </span>
        {!affordable && !unavailable && (
          <span
            className="h-1 overflow-hidden rounded-full bg-ink"
            title={t("{v1} more points needed", { v1: (reward.cost - balance).toLocaleString() })}
          >
            <span className="block h-full rounded-full" style={{ width: `${progress}%`, background: color }} />
          </span>
        )}
      </span>
    </button>
  );
}

function RedeemView({ slug, reward, balance, onDone }: { slug: string; reward: ChannelReward; balance: number; onDone(): void }) {
  const [text, setText] = useState("");
  const queryClient = useQueryClient();
  const redeem = useMutation({
    mutationFn: () => redeemReward(slug, reward.id, reward.needsInput ? text.trim() : undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["channel-points", slug] });
      setTimeout(onDone, 1_200);
    },
  });
  const missing = balance - reward.cost;
  const blocked = reward.paused
    ? t("Paused by the streamer")
    : missing < 0
      ? t("{v1} more points needed", { v1: (-missing).toLocaleString() })
      : null;
  const color = reward.color ?? "#53fc18";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-lg p-3" style={{ backgroundColor: `${color}26` }}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: color }}>
          <Coins className="size-5 text-white drop-shadow" />
        </span>
        <div className="min-w-0">
          <p className="text-[0.8125rem] font-semibold text-paper">{reward.title}</p>
          <p className="text-xs font-semibold text-signal tabular">
            {reward.cost.toLocaleString()} {t("points")}
          </p>
        </div>
      </div>
      {reward.description && (
        <p data-selectable className="text-xs leading-relaxed break-words whitespace-pre-line text-mist">
          <ChatText text={reward.description} />
        </p>
      )}
      {reward.needsInput && (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder={reward.prompt || t("Your message")}
          aria-label={t("Your message for this reward")}
          className="resize-none rounded-lg border border-seam bg-ink px-3 py-2 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
        />
      )}
      {redeem.error && <p className="text-2xs text-alert">{describeError(redeem.error)}</p>}
      {redeem.isSuccess ? (
        <p className="flex h-9 items-center justify-center gap-1.5 rounded-md bg-signal-soft text-xs font-semibold text-signal">
          <Check animateOnHover animateOnTap className="size-4" /> {t("Redeemed!")}
        </p>
      ) : (
        <button
          type="button"
          disabled={Boolean(blocked) || redeem.isPending || (reward.needsInput && !text.trim())}
          onClick={() => redeem.mutate()}
          className={`h-9 rounded-lg text-xs font-bold ${KEY_BASE} ${KEY_PRIMARY}`}
        >
          {blocked ?? (redeem.isPending ? t("Redeeming…") : t("Redeem for {v1}", { v1: reward.cost.toLocaleString() }))}
        </button>
      )}
    </div>
  );
}
