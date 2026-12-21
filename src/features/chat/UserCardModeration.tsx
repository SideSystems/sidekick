import { useState } from "react";
import { Ban, Undo2 } from "lucide-react";
import { Timer } from "@/components/animate-ui/icons/timer";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { MAX_TIMEOUT_MINUTES } from "@/kick/official/moderation";
import type { ChatBan } from "@/kick/unofficial/kickEmotes";
import { REASON_MAX } from "./modCommands";
import { formatMinutes, type ModTarget, type useModeration } from "./useModeration";
import { t } from "@/i18n";

const PRESETS = [1, 10, 60, 1_440, 10_080] as const;
const PRESET_LABEL: Record<(typeof PRESETS)[number], string> = { 1: "1 min", 10: "10 min", 60: "1 h", 1_440: "1 day", 10_080: "1 week" };

/** "7:05", "1:02:09" or "2 d 3 h" for what is left of a timeout. */
export function remaining(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds >= 86_400) return `${Math.floor(seconds / 86_400)} d ${Math.floor((seconds % 86_400) / 3600)} h`;
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const clock = `${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}

const FIELD =
  "h-8 min-w-0 rounded-lg border border-seam bg-ink/70 px-2.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line";
const CHIP =
  "h-8 shrink-0 rounded-lg bg-raised px-2.5 text-2xs font-medium text-mist transition-colors hover:bg-hover hover:text-paper disabled:opacity-40";

/** The ban or timeout still in force: a timeout that ran out while the card was open is over. */
function inForce(ban: ChatBan | null, now: number): ChatBan | null {
  return ban && (ban.permanent || (ban.expiresAt ?? 0) > now) ? ban : null;
}

/** The ban or timeout in force, at the top of a chatter's card, with a button that lifts it. Nothing when there is none. */
export function ModerationStatus({
  moderation,
  target,
  ban,
}: {
  moderation: ReturnType<typeof useModeration>;
  target: ModTarget;
  /** Set while they are banned or timed out here. */
  ban: ChatBan | null;
}) {
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const current = inForce(ban, now);
  if (!current) return null;
  return (
    <div className={cn("mx-4 mt-3 flex items-center gap-2 rounded-xl px-3 py-2", current.permanent ? "bg-alert/10" : "bg-amber/10")}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-xs font-semibold", current.permanent ? "text-alert" : "text-amber")}>
          {current.permanent ? t("Banned") : t("Timed out")}
        </span>
        {!current.permanent && current.expiresAt !== null && (
          <span className="font-mono text-2xs text-mist tabular">
            {remaining(current.expiresAt - now)} {t("left")}
          </span>
        )}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void moderation.unban(target, current.permanent ? "ban" : "timeout").finally(() => setBusy(false));
        }}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-signal-soft px-2.5 text-xs font-semibold text-signal transition-colors hover:bg-signal/20 disabled:opacity-40"
      >
        <Undo2 className="size-3.5" />
        {current.permanent ? t("Unban") : t("Lift timeout")}
      </button>
    </div>
  );
}

/**
 * A moderator's tools on a chatter's card: timeout presets or a custom length, ban (asks twice). Only what fits: a timed out
 * chatter can still be banned, a banned one only unbanned (the status above has that button).
 */
export function UserCardModeration({
  moderation,
  target,
  ban,
}: {
  moderation: ReturnType<typeof useModeration>;
  target: ModTarget;
  ban: ChatBan | null;
}) {
  const now = useNow();
  const current = inForce(ban, now);
  const [reason, setReason] = useState("");
  const [custom, setCustom] = useState("");
  const [confirmBan, setConfirmBan] = useState(false);
  const [busy, setBusy] = useState(false);

  const why = reason.trim() || undefined;
  const run = async (task: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    await task();
    setBusy(false);
    setConfirmBan(false);
  };
  const customMinutes = Number(custom);
  const customOk = Number.isInteger(customMinutes) && customMinutes >= 1 && customMinutes <= MAX_TIMEOUT_MINUTES;

  if (current?.permanent) return <p className="py-2 text-center text-xs text-fog">{t("Banned. Unban them above to moderate again.")}</p>;
  const timedOut = current !== null;

  return (
    <div className="flex flex-col gap-2">
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, REASON_MAX))}
        placeholder={t("Reason (optional)")}
        aria-label={t("Reason")}
        className={FIELD}
      />

      {!timedOut && (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Timeout")}>
            {PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                disabled={busy}
                onClick={() => void run(() => moderation.timeout(target, minutes, why))}
                className={CHIP}
              >
                {PRESET_LABEL[minutes]}
              </button>
            ))}
          </div>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (customOk) void run(() => moderation.timeout(target, customMinutes, why));
            }}
          >
            <input
              inputMode="numeric"
              value={custom}
              onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 5))}
              placeholder={t("Minutes")}
              aria-label={t("Timeout minutes")}
              className={cn(FIELD, "flex-1")}
            />
            <button
              type="submit"
              disabled={!customOk || busy}
              title={customOk ? t("Time out for {v1}", { v1: formatMinutes(customMinutes) }) : undefined}
              className={cn(CHIP, "inline-flex items-center gap-1.5")}
            >
              <Timer animateOnHover animateOnTap className="size-3.5" />
              {t("Timeout")}
            </button>
          </form>
        </>
      )}

      <div className="flex gap-1.5">
        {confirmBan ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => moderation.ban(target, why))}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-alert text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              <Ban className="size-3.5" />
              {t("Confirm ban")}
            </button>
            <button type="button" onClick={() => setConfirmBan(false)} className={CHIP}>
              {t("Cancel")}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmBan(true)}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-alert/15 text-xs font-semibold text-alert transition-colors hover:bg-alert/25 disabled:opacity-40"
          >
            <Ban className="size-3.5" />
            {t("Ban")}
          </button>
        )}
      </div>
    </div>
  );
}
