import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins, ShieldCheck, Target, Volume2, VolumeX } from "lucide-react";
import { Check } from "@/components/animate-ui/icons/check";
import { ChevronUp } from "@/components/animate-ui/icons/chevron-up";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatCountdown, formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import type { ChatPrediction } from "@/kick/types";
import { getChannelPoints } from "@/kick/unofficial/channelPoints";
import { betOnPrediction, MIN_BET } from "@/kick/unofficial/prediction";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { BallPit } from "./BallPit";
import { ballSoundsMuted, setBallSoundsMuted } from "./ballSounds";
import { setBannerCollapsed, useBannerCollapse } from "./bannerCollapse";
import { mergeBet, type ChatBuffer } from "./chatBuffer";
import { openPointsPanel } from "./pointsPanel";
import { ballsFor } from "./predictionBalls";
import { useModeration } from "./useModeration";
import { t } from "@/i18n";

/** How long a finished prediction's result stays up after we saw it end. */
const RESULT_VISIBLE_MS = 90_000;
/** Kick's two outcome colours. */
export const OUTCOME_COLORS = ["#18FBB0", "#FEA0A0"] as const;
const SHARES = [
  { label: "10%", of: 0.1 },
  { label: "25%", of: 0.25 },
  { label: "50%", of: 0.5 },
  { label: "All in", of: 1 },
] as const;

function points(value: number): string {
  return Math.round(value).toLocaleString();
}

/** A colour at a fraction of its strength, for tinted backgrounds. */
const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

const NO_SUBSCRIBE = () => () => undefined;

/** The prediction to show (running, or just ended), or null. Shared by the strip and the panel. */
export function usePrediction(buffer: ChatBuffer | null): ChatPrediction | null {
  const prediction = useSyncExternalStore(
    buffer ? buffer.subscribe : NO_SUBSCRIBE,
    buffer ? () => buffer.getSnapshot().prediction : () => null,
  );
  const [, expire] = useState(0);
  const settledAt = prediction?.settledAt ?? null;
  useEffect(() => {
    if (settledAt === null) return;
    const left = settledAt + RESULT_VISIBLE_MS - Date.now();
    if (left <= 0) return;
    const timer = setTimeout(() => expire((n) => n + 1), left + 20);
    return () => clearTimeout(timer);
  }, [settledAt]);
  if (!prediction) return null;
  if (settledAt !== null && Date.now() - settledAt > RESULT_VISIBLE_MS) return null;
  return prediction;
}

const share = (amountOn: number, total: number) => (total > 0 ? Math.round((amountOn / total) * 100) : 50);

/** What a point on this outcome pays if it wins; null while nobody has bet on it. */
function payoutRate(outcome: ChatPrediction["outcomes"][number], total: number): number | null {
  const value = outcome.returnRate ?? (outcome.amount > 0 && total > 0 ? total / outcome.amount : null);
  return value !== null && value > 0 ? value : null;
}

function statusOf(prediction: ChatPrediction, secondsLeft: number): { text: string; open: boolean } {
  const open = prediction.state === "ACTIVE" && secondsLeft > 0;
  if (open) return { text: formatCountdown(secondsLeft), open };
  if (prediction.state === "RESOLVED") return { text: "Ended", open };
  if (prediction.state === "CANCELLED") return { text: "Cancelled", open };
  return { text: t("Betting closed"), open };
}

/**
 * The prediction above the chat list, kept small: the question, the share and points on each
 * side, the total and the time left. Click it to open the points panel, where you bet (and a
 * moderator runs it). The arrow folds it to one line.
 */
export function PredictionBanner({ buffer }: { buffer: ChatBuffer }) {
  const prediction = usePrediction(buffer);
  if (!prediction) return null;
  return <PredictionBannerActive prediction={prediction} />;
}

function PredictionBannerActive({ prediction }: { prediction: ChatPrediction }) {
  const now = useNow();
  const collapsed = useBannerCollapse((s) => s.prediction) === prediction.id;
  const [first, second] = prediction.outcomes;
  if (!first || !second) return null;

  const total = first.amount + second.amount;
  const secondsLeft = prediction.endsAt === null ? 0 : Math.max(0, Math.ceil((prediction.endsAt - now) / 1000));
  const status = statusOf(prediction, secondsLeft);
  const winnerId = prediction.state === "RESOLVED" ? prediction.winningOutcomeId : null;

  return (
    <div className="mx-2 mt-1 mb-1.5 flex shrink-0 items-stretch overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.06] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]">
      <button
        type="button"
        onClick={() => openPointsPanel("prediction")}
        title={t("Open the prediction")}
        aria-label={t("Prediction: {title}. Open it", { title: prediction.title })}
        className="min-w-0 flex-1 px-3 py-2 text-left transition-colors hover:bg-hover/60"
      >
        <span className="flex items-center gap-1.5 text-2xs">
          <Target className="size-3.5 shrink-0 text-signal" />
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-paper">{prediction.title}</span>
          <span className={cn("shrink-0 tabular", status.open ? "font-mono font-medium text-signal" : "text-fog")}>{status.text}</span>
        </span>
        {/* Folding closes the row's height (1fr → 0fr animates, auto doesn't) and fades the details, so what is below follows smoothly. */}
        <span
          aria-hidden={collapsed}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out-quick motion-reduce:transition-none",
            collapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
          )}
        >
          <span className="block min-h-0 overflow-hidden">
            <span className="mt-1.5 flex items-end justify-between gap-2">
              {[first, second].map((outcome, i) => {
                const color = OUTCOME_COLORS[i] ?? OUTCOME_COLORS[0];
                const lost = winnerId !== null && winnerId !== outcome.id;
                return (
                  <span key={outcome.id} className={cn("flex min-w-0 flex-col", i === 1 && "items-end text-right", lost && "opacity-45")}>
                    <span className="flex max-w-full items-center gap-1 truncate text-2xs font-semibold" style={{ color }}>
                      {winnerId === outcome.id && <Check animateOnHover animateOnTap className="size-3 shrink-0" strokeWidth={3} />}
                      <span className="truncate">{outcome.title}</span>
                    </span>
                    <span className="font-mono text-xs text-paper tabular">
                      <span className="font-bold">{share(outcome.amount, total)}%</span>
                      <span className="text-fog"> · {formatViewers(outcome.amount)}</span>
                    </span>
                  </span>
                );
              })}
            </span>
            <span
              className="mt-1.5 flex h-1.5 gap-[3px]"
              role="img"
              aria-label={`${share(first.amount, total)}% on ${first.title}, ${share(second.amount, total)}% on ${second.title}`}
            >
              {[first, second].map((outcome, i) => (
                <span
                  key={outcome.id}
                  className="min-w-0 rounded-full transition-[flex-grow,opacity] duration-500 ease-out-quick"
                  style={{
                    flexGrow: total > 0 ? outcome.amount : 1,
                    flexBasis: 0,
                    background: OUTCOME_COLORS[i],
                    opacity: winnerId !== null && winnerId !== outcome.id ? 0.35 : 1,
                    minWidth: total > 0 && outcome.amount === 0 ? 4 : undefined,
                  }}
                />
              ))}
            </span>
            <span className="mt-1 block text-center font-mono text-2xs text-fog tabular">
              {points(total)} {t("points")}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => setBannerCollapsed("prediction", collapsed ? null : prediction.id)}
        aria-label={collapsed ? t("Show the prediction details") : t("Fold the prediction")}
        title={collapsed ? t("Show details") : t("Fold")}
        className="flex w-8 shrink-0 items-start justify-center pt-2.5 text-fog transition-colors hover:bg-hover hover:text-paper"
      >
        <ChevronUp
          animateOnHover
          animateOnTap
          className={cn("size-4 transition-transform duration-200 ease-out-quick", collapsed && "rotate-180")}
        />
      </button>
    </div>
  );
}

/**
 * The whole prediction, in the points panel: the pit of balls (a ball per point, the colours
 * are the split), the outcomes, a way to bet, and for moderators the controls to close betting,
 * pick the winner or refund everyone.
 */
export function PredictionView({ buffer, slug, history = null }: { buffer: ChatBuffer; slug: string; history?: ChatPrediction | null }) {
  // The running prediction, else the channel's latest (an ended one, read-only).
  const live = usePrediction(buffer);
  const prediction = live ?? history;
  const now = useNow();
  const session = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const queryClient = useQueryClient();
  const balance =
    useQuery({
      queryKey: ["channel-points", slug],
      queryFn: () => getChannelPoints(slug),
      enabled: session === "connected",
      staleTime: 30_000,
    }).data ?? 0;
  const [choice, setChoice] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  // Kept by the query client, not here: closing and opening the panel must not allow a second bet while one is on its way.
  const betKey = ["prediction-bet", slug];
  const busy = useIsMutating({ mutationKey: betKey }) > 0;
  const placeBet = useMutation({
    mutationKey: betKey,
    // Offline it fails now; the default would hold the bet and send it once back online.
    networkMode: "always",
    mutationFn: (bet: { on: ChatPrediction; outcomeId: string; amount: number }) => betOnPrediction(slug, bet.outcomeId, bet.amount),
    onSuccess: (updated, { on, outcomeId, amount }) => {
      buffer.setPrediction(mergeBet(buffer.getSnapshot().prediction, on, updated, outcomeId, amount));
      void queryClient.invalidateQueries({ queryKey: ["channel-points", slug] });
    },
  });
  const [error, setError] = useState<string | null>(null);
  const moderation = useModeration(slug);
  const [confirmWinner, setConfirmWinner] = useState<string | null>(null);

  if (!prediction) return <p className="py-6 text-center text-xs text-fog">{t("No prediction right now.")}</p>;
  const [first, second] = prediction.outcomes;
  if (!first || !second) return null;

  const total = first.amount + second.amount;
  const secondsLeft = prediction.endsAt === null ? 0 : Math.max(0, Math.ceil((prediction.endsAt - now) / 1000));
  const status = statusOf(prediction, secondsLeft);
  const open = status.open;
  const vote = prediction.userVote;
  const canBet = open && session === "connected";
  // Like on kick.com: a bet can grow, but it stays on its side.
  const canPick = canBet && vote === null;
  const pick = vote?.outcomeId ?? choice;
  const value = Number(amount);
  const valid = pick !== null && Number.isInteger(value) && value >= MIN_BET && value <= balance;
  const settled = prediction.state === "RESOLVED" || prediction.state === "CANCELLED";
  const winnerIndex = prediction.state === "RESOLVED" ? prediction.outcomes.findIndex((o) => o.id === prediction.winningOutcomeId) : -1;
  const winnerOutcome = prediction.outcomes[winnerIndex];
  const chosen = prediction.outcomes.findIndex((o) => o.id === pick);
  const chosenColor = OUTCOME_COLORS[chosen] ?? OUTCOME_COLORS[0];
  const manage = moderation.can && (prediction.state === "ACTIVE" || prediction.state === "LOCKED");

  const bet = () => {
    if (!valid || pick === null || queryClient.isMutating({ mutationKey: betKey }) > 0) return;
    setError(null);
    placeBet.mutate(
      { on: prediction, outcomeId: pick, amount: value },
      {
        // The form stays for adding more: a second Enter must not bet the same points again.
        onSuccess: () => setAmount(""),
        onError: (e) => setError(describeError(e)),
      },
    );
  };

  const myOutcome = vote ? prediction.outcomes.find((o) => o.id === vote.outcomeId) : undefined;
  const won = prediction.state === "RESOLVED" && vote !== null && vote.outcomeId === prediction.winningOutcomeId;
  const payout = vote && myOutcome ? vote.amount * (payoutRate(myOutcome, total) ?? 0) : 0;

  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-sm leading-snug font-bold break-words text-paper">{prediction.title}</p>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-2xs tabular",
              open ? "bg-signal-soft font-mono font-medium text-signal" : "bg-ink/60 text-mist",
            )}
          >
            {open ? t("Closes in {text}", { text: status.text }) : status.text}
          </span>
        </div>
        {total > 0 && (
          <p className="mt-0.5 font-mono text-2xs text-fog tabular">
            {points(total)} {t("points in")}
          </p>
        )}
      </div>

      {/* One container: a ball per point, in the colour of the outcome it is on. */}
      <div className="relative h-28 overflow-hidden rounded-lg bg-ink/60 ring-1 ring-white/[0.04]">
        <BallPit
          groups={[first, second].map((outcome, i) => ({
            count: ballsFor(outcome.amount, total),
            color: OUTCOME_COLORS[i] ?? OUTCOME_COLORS[0],
            // The losing side greys out; a cancelled prediction has no winner, so everything does.
            dimmed: prediction.state === "CANCELLED" || (prediction.state === "RESOLVED" && prediction.winningOutcomeId !== outcome.id),
          }))}
          className="size-full"
        />
        <BallSoundToggle />
        {settled && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 [text-shadow:0_1px_6px_rgb(0_0_0/0.7)]">
            {winnerIndex >= 0 && winnerOutcome ? (
              <>
                <span className="max-w-[80%] truncate text-2xs font-semibold text-paper">
                  {t("Winner ·")} <span style={{ color: OUTCOME_COLORS[winnerIndex] }}>{winnerOutcome.title}</span>
                </span>
                <span className="font-mono text-xl leading-none font-bold tabular" style={{ color: OUTCOME_COLORS[winnerIndex] }}>
                  {share(winnerOutcome.amount, total)}%
                </span>
              </>
            ) : (
              <span className="text-xs font-semibold text-mist">{t("Cancelled")}</span>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2" role={canPick ? "radiogroup" : undefined} aria-label={prediction.title}>
        {[first, second].map((outcome, i) => {
          const color = OUTCOME_COLORS[i] ?? OUTCOME_COLORS[0];
          const selected = pick === outcome.id && canBet;
          const winner = prediction.winningOutcomeId === outcome.id && prediction.state === "RESOLVED";
          const lost = prediction.state === "RESOLVED" && !winner;
          const mine = vote?.outcomeId === outcome.id;
          const rate = payoutRate(outcome, total);
          return (
            <button
              key={outcome.id}
              type="button"
              role={canPick ? "radio" : undefined}
              aria-checked={canPick ? selected : undefined}
              disabled={!canPick}
              onClick={() => setChoice(outcome.id)}
              style={{
                background: selected || winner ? tint(color, 14) : undefined,
                boxShadow: selected || winner ? `inset 0 0 0 1.5px ${color}` : mine ? `inset 0 0 0 1.5px ${tint(color, 55)}` : undefined,
              }}
              className={cn(
                "flex min-w-0 flex-col items-start gap-1 rounded-lg bg-ink/60 px-2.5 py-2 text-left transition-[background-color,box-shadow,opacity,transform] duration-150",
                canPick ? "cursor-pointer hover:bg-hover active:scale-[0.98]" : "cursor-default",
                lost && "opacity-45",
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-bold" style={{ color }}>
                  {outcome.title}
                </span>
                {winner && <Check animateOnHover animateOnTap className="size-4 shrink-0" style={{ color }} strokeWidth={3} />}
              </span>
              <span className="font-mono text-lg leading-none font-bold text-paper tabular">{share(outcome.amount, total)}%</span>
              <span className="flex w-full items-center gap-1 text-2xs text-mist">
                <Coins className="size-3 shrink-0 text-fog" />
                <span className="font-mono tabular">{formatViewers(outcome.amount)}</span>
                <span
                  className="ml-auto rounded-md px-1.5 py-px font-mono font-semibold tabular"
                  style={{ background: tint(color, 14), color }}
                >
                  {rate !== null ? `×${rate.toFixed(2)}` : "—"}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {canBet && (
        <div className="flex flex-col gap-2 motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Coins className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fog" />
              <input
                inputMode="numeric"
                aria-label={t("Points to bet")}
                placeholder={t("You have {v1}", { v1: points(balance) })}
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 12))}
                onKeyDown={(e) => e.key === "Enter" && bet()}
                className="h-9 w-full rounded-lg border border-seam bg-ink/70 pr-2.5 pl-8 font-mono text-xs text-paper tabular outline-none placeholder:font-sans placeholder:text-fog focus:border-signal-line"
              />
            </div>
            {SHARES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setAmount(String(Math.max(MIN_BET, Math.floor(balance * preset.of))))}
                disabled={balance < MIN_BET}
                className="h-9 shrink-0 rounded-lg bg-ink/60 px-2 text-2xs font-medium text-mist transition-colors hover:bg-hover hover:text-paper disabled:opacity-40"
              >
                {t(preset.label)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={bet}
            disabled={!valid || busy}
            style={valid && !busy ? { background: chosenColor } : undefined}
            className="h-9 rounded-lg text-xs font-bold text-[#0b0e0f] transition-[filter,background-color] hover:brightness-110 disabled:bg-seam-strong disabled:text-fog"
          >
            {busy
              ? t("Placing…")
              : pick === null
                ? t("Pick an outcome")
                : value > 0 && value < MIN_BET
                  ? t("At least {v1} points", { v1: MIN_BET })
                  : t(vote ? "Add to {v1}" : "Predict {v1}", { v1: prediction.outcomes[chosen]?.title ?? "" })}
          </button>
        </div>
      )}

      {vote && myOutcome && (
        <p
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs",
            won ? "bg-signal-soft text-signal" : "bg-ink/50 text-mist",
          )}
        >
          <Coins className="size-3.5 shrink-0" />
          <span className="min-w-0">
            {prediction.state === "CANCELLED" ? (
              <>
                {t("Cancelled: your")} {points(vote.amount)} {t("points are back.")}
              </>
            ) : prediction.state === "RESOLVED" ? (
              won ? (
                <span className="font-semibold">
                  {t("You won +")}
                  {points(payout)} {t("points!")}
                </span>
              ) : (
                <>
                  {t("You lost")} {points(vote.amount)} {t("points.")}
                </>
              )
            ) : (
              <>
                {t("You bet")} <span className="font-semibold text-paper">{points(vote.amount)}</span> {t("on")}{" "}
                <span
                  className="font-semibold"
                  style={{
                    color: OUTCOME_COLORS[prediction.outcomes.indexOf(myOutcome)],
                  }}
                >
                  {myOutcome.title}
                </span>
                {payoutRate(myOutcome, total) !== null && (
                  <>
                    {" "}
                    {t("· wins")} {points(payout)}
                  </>
                )}
              </>
            )}
          </span>
        </p>
      )}
      {open && vote === null && session !== "connected" && (
        <p className="text-2xs text-fog">
          {kickSessionPossible ? t("Sign in to kick.com (Settings → Account) to bet.") : noKickSessionOnLinuxHint()}
        </p>
      )}
      {error && (
        <p role="alert" className="text-2xs text-alert">
          {error}
        </p>
      )}

      {manage && (
        <div className="flex flex-col gap-2 rounded-lg bg-ink/40 p-2.5">
          <p className="flex items-center gap-1.5 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">
            <ShieldCheck className="size-3 text-signal" />
            {t("Moderator")}
          </p>
          {open ? (
            <button
              type="button"
              onClick={() => void moderation.lockBets(prediction.id)}
              className="h-9 rounded-lg bg-raised text-xs font-semibold text-paper ring-1 ring-white/[0.08] transition-colors hover:bg-hover"
            >
              {t("Close betting now")}
            </button>
          ) : (
            <>
              <p className="text-2xs text-fog">{t("Who won?")}</p>
              <div className="grid grid-cols-2 gap-2">
                {[first, second].map((outcome, i) => {
                  const color = OUTCOME_COLORS[i] ?? OUTCOME_COLORS[0];
                  const confirming = confirmWinner === outcome.id;
                  return (
                    <button
                      key={outcome.id}
                      type="button"
                      onClick={() => {
                        if (!confirming) return setConfirmWinner(outcome.id);
                        setConfirmWinner(null);
                        void moderation.settlePrediction(prediction.id, outcome.id);
                      }}
                      style={
                        confirming
                          ? { background: color, color: "#0b0e0f" }
                          : {
                              color,
                              boxShadow: `inset 0 0 0 1.5px ${tint(color, 60)}`,
                            }
                      }
                      className="h-9 min-w-0 truncate rounded-lg px-2 text-xs font-bold transition-[filter,background-color] hover:brightness-110"
                    >
                      {confirming ? `Confirm: ${outcome.title}` : outcome.title}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <RefundButton onConfirm={() => void moderation.refundPrediction(prediction.id)}>{t("Cancel prediction and refund")}</RefundButton>
        </div>
      )}
    </div>
  );
}

/** Refunding is irreversible: the first click asks. */
function RefundButton({ onConfirm, children }: { onConfirm(): void; children: ReactNode }) {
  const [asked, setAsked] = useState(false);
  return (
    <button
      type="button"
      onClick={() => (asked ? onConfirm() : setAsked(true))}
      onBlur={() => setAsked(false)}
      className={cn(
        "h-7 rounded-lg text-2xs font-semibold transition-colors",
        asked ? "bg-alert text-white" : "text-fog hover:bg-alert/10 hover:text-alert",
      )}
    >
      {asked ? t("Click again to refund everyone") : children}
    </button>
  );
}

/** Small corner button: the balls' knocking sounds on or off. */
function BallSoundToggle() {
  const muted = useSyncExternalStore(ballSoundsMuted.subscribe, ballSoundsMuted.get);
  const label = muted ? t("Turn the ball sounds on") : t("Turn the ball sounds off");
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => setBallSoundsMuted(!muted)}
      className="absolute top-1 right-1 grid size-6 place-items-center rounded-md text-fog/70 transition-colors duration-150 hover:bg-white/10 hover:text-paper"
    >
      {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
    </button>
  );
}
