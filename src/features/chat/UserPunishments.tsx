import { useQuery } from "@tanstack/react-query";
import { Ban, Undo2 } from "lucide-react";
import { Clock } from "@/components/animate-ui/icons/clock";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { listBans, type BannedUser } from "@/kick/unofficial/modTools";
import { formatMinutes } from "./useModeration";
import { punishmentsOf, usePunishmentLog, type PunishmentEntry } from "./punishmentLog";
import { t } from "@/i18n";

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const yearDayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const MATCH_MS = 90_000;

/** "Today 21:09", "12 Sep" or "12 Sep 2025". */
function when(at: number | null): string {
  if (at === null) return "";
  const date = new Date(at);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return t("Today {v1}", { v1: formatClock(at) });
  return date.getFullYear() === now.getFullYear() ? dayFormat.format(at) : yearDayFormat.format(at);
}

interface Row {
  key: string;
  kind: "timeout" | "ban" | "unban";
  title: string;
  at: number | null;
  reason: string | null;
  by: string | null;
  /** In force now: the ban Kick lists for this chatter. */
  active: boolean;
}

/** The ban in force (from Kick's list) first, then what this app did, newest first; an entry Kick's list already covers is dropped. */
export function punishmentRows(current: BannedUser | null, entries: readonly PunishmentEntry[]): Row[] {
  const rows: Row[] = [];
  if (current) {
    rows.push({
      key: "now",
      kind: current.permanent ? "ban" : "timeout",
      title: current.permanent ? "Banned" : t("Timeout until {v1}", { v1: current.expiresAt ? when(current.expiresAt) : "later" }),
      at: current.bannedAt,
      reason: current.reason,
      by: current.bannedBy,
      active: true,
    });
  }
  entries.forEach((e, i) => {
    const kind = current && current.bannedAt !== null && e.kind !== "unban" && Math.abs(e.at - current.bannedAt) < MATCH_MS;
    if (kind) return;
    rows.push({
      key: `${e.at}-${i}`,
      kind: e.kind,
      title: e.kind === "timeout" ? `Timeout, ${formatMinutes(e.minutes ?? 0)}` : e.kind === "ban" ? "Banned" : t("Ban or timeout lifted"),
      at: e.at,
      reason: e.reason ?? null,
      by: e.by ?? null,
      active: false,
    });
  });
  return rows;
}

const ICON: Record<Row["kind"], ReactNode> = {
  timeout: <Clock animateOnHover animateOnTap className="size-3.5" />,
  ban: <Ban className="size-3.5" />,
  unban: <Undo2 className="size-3.5" />,
};
const TONE: Record<Row["kind"], string> = {
  timeout: "bg-amber/12 text-amber",
  ban: "bg-alert/12 text-alert",
  unban: "bg-signal-soft text-signal",
};

/**
 * What has been done to a chatter here: the ban or timeout in force now, with the reason and who gave it (Kick's list), and
 * what this app timed out, banned or lifted before. Kick has no log of past punishments, so the older part only holds what
 * this device did.
 */
export function UserPunishments({ slug, userId }: { slug: string; userId: number }) {
  const bans = useQuery({ queryKey: ["channel-bans", slug], queryFn: () => listBans(slug), staleTime: 15_000 });
  const entries = usePunishmentLog((s) => s.entries);
  const current = bans.data?.find((b) => b.id === userId) ?? null;
  const rows = punishmentRows(current, punishmentsOf(entries, slug, userId));

  return (
    <div className="flex flex-col gap-2">
      {bans.isError && (
        <p className="text-xs text-alert" role="alert">
          {t("Could not read the ban list.")} {describeError(bans.error)}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-fog">
          {bans.isPending ? t("Loading…") : t("Nothing on record. A timeout or ban from here shows up in this list.")}
        </p>
      ) : (
        <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto overscroll-contain">
          {rows.map((row) => (
            <li
              key={row.key}
              className={cn("grid grid-cols-[28px_1fr] gap-2.5 rounded-xl bg-ink/70 px-3 py-2.5", row.active && "ring-1 ring-amber/35")}
            >
              <span className={cn("grid size-7 place-items-center rounded-lg", TONE[row.kind])}>{ICON[row.kind]}</span>
              <div className="min-w-0">
                <p className="flex items-baseline gap-2">
                  <b className="text-[0.8125rem] font-semibold text-paper">{row.title}</b>
                  <time className="ml-auto shrink-0 font-mono text-[0.625rem] text-fog">{when(row.at)}</time>
                </p>
                <p className="text-[0.8125rem] break-words text-mist" data-selectable>
                  {row.reason ?? t("No reason given")}
                </p>
                <p className="text-xs text-fog">
                  {row.by ? `by ${row.by}` : t("by someone")}
                  {row.active ? t(" · in force now") : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-center text-2xs text-fog">{t("Older entries are only what this device did: Kick does not keep a log to read.")}</p>
    </div>
  );
}
