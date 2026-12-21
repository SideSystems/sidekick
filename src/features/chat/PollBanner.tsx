import { useState, useSyncExternalStore } from "react";
import { BarChart3 } from "lucide-react";
import { Check } from "@/components/animate-ui/icons/check";
import { ChevronUp } from "@/components/animate-ui/icons/chevron-up";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import type { ChatPoll } from "@/kick/types";
import { votePoll } from "@/kick/unofficial/poll";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { setBannerCollapsed, useBannerCollapse } from "./bannerCollapse";
import type { ChatBuffer } from "./chatBuffer";
import { useModeration } from "./useModeration";
import { t } from "@/i18n";

/** The options are keycaps (see components/buttonStyles.ts): a dark face with an edge below it. */
const OPTION_EDGE = "shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-3px_0_var(--color-seam-strong)]";
const OPTION_EDGE_HOVER =
  "hover:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.22),inset_0_-3px_0_var(--color-seam-strong)] active:translate-y-0.5 active:shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-1px_0_var(--color-seam-strong)]";
const OPTION_EDGE_MINE =
  "shadow-[inset_0_0_0_1px_var(--color-signal-line),inset_0_-3px_0_color-mix(in_srgb,var(--color-signal)_35%,transparent)]";

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The option that clearly won: most votes, no tie. */
function winnerId(poll: ChatPoll): number | null {
  const top = Math.max(...poll.options.map((o) => o.votes));
  const leaders = poll.options.filter((o) => o.votes === top);
  return top > 0 && leaders.length === 1 ? (leaders[0]?.id ?? null) : null;
}

/**
 * The channel's poll above the chat list: options with live results and the
 * time left. Click an option to vote (needs the kick.com session); the result
 * stays up for a short while after it ends, like on kick.com.
 */
export function PollBanner({ buffer, slug }: { buffer: ChatBuffer; slug: string }) {
  const poll = useSyncExternalStore(buffer.subscribe, () => buffer.getSnapshot().poll);
  if (!poll) return null;
  return <PollBannerActive buffer={buffer} slug={slug} poll={poll} />;
}

function PollBannerActive({
  buffer,
  slug,
  poll,
}: {
  buffer: ChatBuffer;
  slug: string;
  poll: NonNullable<ReturnType<ChatBuffer["getSnapshot"]>["poll"]>;
}) {
  const session = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const moderation = useModeration(slug);
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const collapsedKey = useBannerCollapse((s) => s.poll);

  if (now >= poll.resultsUntil) return null;
  const active = now < poll.endsAt;
  const collapsed = collapsedKey === poll.title;
  const total = poll.options.reduce((sum, o) => sum + o.votes, 0);
  const canVote = active && !poll.hasVoted && session === "connected";
  const winner = active ? null : winnerId(poll);
  // The line along the top runs down with the time left.
  const timeLeft = active && poll.durationMs ? Math.min(1, Math.max(0, (poll.endsAt - now) / poll.durationMs)) : null;

  const vote = (optionId: number) => {
    if (!canVote) return;
    setError(null);
    // Counted at once; Kick's next update replaces the numbers.
    buffer.setPoll({
      ...poll,
      hasVoted: true,
      votedOptionId: optionId,
      options: poll.options.map((o) => (o.id === optionId ? { ...o, votes: o.votes + 1 } : o)),
    });
    votePoll(slug, optionId).catch((e: unknown) => {
      buffer.setPoll(poll);
      setError(describeError(e));
    });
  };

  return (
    <div className="relative mx-2 mt-1 mb-1.5 shrink-0 overflow-hidden rounded-xl bg-raised px-3 py-2.5 ring-1 ring-white/[0.06] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]">
      {timeLeft !== null && (
        <span
          aria-hidden
          className="absolute top-0 left-0 h-0.5 bg-signal transition-[width] duration-1000 ease-linear"
          style={{ width: `${timeLeft * 100}%` }}
        />
      )}
      <div
        className={cn("flex items-center gap-1.5 text-2xs text-fog", collapsed && "cursor-pointer")}
        onClick={collapsed ? () => setBannerCollapsed("poll", null) : undefined}
      >
        <BarChart3 className="size-3.5 shrink-0 text-signal" />
        {collapsed ? (
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-paper">{poll.title}</span>
        ) : (
          <span className="flex-1 font-semibold tracking-wide uppercase">{active ? t("Poll") : t("Poll ended")}</span>
        )}
        {active && <span className="font-mono text-mist tabular">{clock(Math.max(0, Math.ceil((poll.endsAt - now) / 1000)))}</span>}
        {!active && collapsed && <span className="text-fog">{t("Ended")}</span>}
        {active && moderation.can && !collapsed && (
          <button
            type="button"
            onClick={() => void moderation.stopPoll()}
            className="ml-1 rounded-md bg-alert/15 px-1.5 py-0.5 font-semibold text-alert transition-colors hover:bg-alert/25"
          >
            {t("End poll")}
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setBannerCollapsed("poll", collapsed ? null : poll.title);
          }}
          aria-label={collapsed ? t("Show the poll") : t("Fold the poll")}
          title={collapsed ? t("Show the poll") : t("Fold (it stays one click away)")}
          className="-mr-1 rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
        >
          <ChevronUp
            animateOnHover
            animateOnTap
            className={cn("size-4 transition-transform duration-200 ease-out-quick", collapsed && "rotate-180")}
          />
        </button>
      </div>
      {/* Folding closes the row's height (1fr → 0fr animates, auto doesn't) and fades the body, so what is below follows smoothly. */}
      <div
        aria-hidden={collapsed}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out-quick motion-reduce:transition-none",
          collapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="mt-1 mb-2.5 text-[0.8125rem] leading-snug font-semibold break-words text-paper">{poll.title}</p>
          <ul className="flex flex-col gap-2" role={canVote ? "radiogroup" : undefined} aria-label={poll.title}>
            {poll.options.map((option) => {
              const percent = total > 0 ? Math.round((option.votes / total) * 100) : 0;
              const mine = poll.votedOptionId === option.id;
              return (
                <li key={option.id}>
                  <button
                    type="button"
                    role={canVote ? "radio" : undefined}
                    aria-checked={canVote ? false : undefined}
                    disabled={!canVote}
                    onClick={() => vote(option.id)}
                    className={cn(
                      "relative flex h-10 w-full items-center gap-2 overflow-hidden rounded-[10px] bg-ink px-3 pb-[3px] text-left text-xs transition-[box-shadow,translate]",
                      mine ? OPTION_EDGE_MINE : OPTION_EDGE,
                      mine && "bg-[#12310a]",
                      canVote ? `cursor-pointer ${OPTION_EDGE_HOVER}` : "cursor-default",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute inset-y-0 left-0 transition-[width] duration-500 ease-out-quick",
                        winner === option.id || mine ? "bg-signal/30" : "bg-white/[0.08]",
                      )}
                      style={{ width: `${percent}%` }}
                    />
                    <span className="relative flex min-w-0 flex-1 items-center gap-1.5 text-paper">
                      {mine && <Check animateOnHover animateOnTap className="size-3.5 shrink-0 text-signal" />}
                      <span className="truncate">{option.label}</span>
                      {winner === option.id && (
                        <span className="shrink-0 rounded-[4px] bg-signal px-1 py-px text-[0.5625rem] leading-none font-bold tracking-[0.1em] text-signal-ink uppercase">
                          {t("Winner")}
                        </span>
                      )}
                    </span>
                    <span className="relative shrink-0 font-mono text-2xs text-mist tabular">
                      {percent}% · {option.votes.toLocaleString()}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {error ? (
            <p role="alert" className="mt-2 text-2xs text-alert">
              {error}
            </p>
          ) : (
            active &&
            !poll.hasVoted &&
            session !== "connected" && (
              <p className="mt-2 text-2xs text-fog">
                {kickSessionPossible ? t("Sign in to kick.com (Settings → Account) to vote.") : noKickSessionOnLinuxHint()}
              </p>
            )
          )}
        </div>
      </div>
    </div>
  );
}
