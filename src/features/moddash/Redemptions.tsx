import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Undo2 } from "lucide-react";
import { Button } from "@/components/Button";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { getChannelActivity, listRedemptions, resolveRedemptions, type Redemption } from "@/kick/unofficial/modTools";
import { formatAgo } from "@/lib/format";
import { useModeration } from "@/features/chat/useModeration";
import { t } from "@/i18n";

/** Asks before refusing, because a refusal gives the viewers their points back. Escape or a click outside keeps the redemptions. */
function RejectDialog({ items, busy, onCancel, onConfirm }: { items: Redemption[]; busy: boolean; onCancel(): void; onConfirm(): void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);
  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reject-dialog-title"
      onClick={onCancel}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[fade-in_180ms_var(--ease-out-quick)]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex w-[420px] max-w-[92vw] flex-col gap-4 rounded-2xl border border-seam-strong bg-graphite p-6 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_200ms_var(--ease-out-quick)]"
      >
        <h2 id="reject-dialog-title" className="text-lg font-semibold tracking-tight text-paper">
          {items.length === 1 ? t("Reject this redemption?") : t("Reject {count} redemptions?", { count: items.length })}
        </h2>
        <p className="text-[0.8125rem] leading-relaxed text-mist">
          {t("The viewers get their channel points back and the rewards are not done.")}
        </p>
        <ul className="max-h-40 overflow-y-auto rounded-xl bg-raised/50 px-3 py-2 text-xs ring-1 ring-white/[0.05]">
          {items.map((r) => (
            <li key={r.id} className="flex justify-between gap-3 py-0.5">
              <span className="truncate font-semibold text-paper">{r.user}</span>
              <span className="truncate text-mist">{r.reward}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} autoFocus>
            {t("Cancel")}
          </Button>
          <Button variant="primary" disabled={busy} onClick={onConfirm}>
            {t("Reject and refund")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Channel-points redemptions waiting for a moderator: mark them done, or refuse them, which gives the viewers their points back. */
export function RedemptionsBody({ slug }: { slug: string }) {
  const { can } = useModeration(slug);
  const now = useNow();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<string[]>([]);
  // The redemptions a refusal waits on, until the moderator confirms it.
  const [confirm, setConfirm] = useState<Redemption[] | null>(null);
  const queue = useQuery({
    queryKey: ["redemptions", slug],
    queryFn: () => listRedemptions(slug),
    enabled: can,
    refetchInterval: 10_000,
    staleTime: 5_000,
  });
  // The activity feed (shared with its widget) hears of a redemption first: when a new one shows up there, read the queue again.
  const latestReward = useQuery({
    queryKey: ["channel-activity", slug],
    queryFn: () => getChannelActivity(slug),
    enabled: can,
    refetchInterval: 10_000,
    staleTime: 5_000,
    select: (events) => events.find((e) => e.type === "RedeemedReward")?.at ?? null,
  }).data;
  useEffect(() => {
    if (latestReward) void queryClient.invalidateQueries({ queryKey: ["redemptions", slug] });
  }, [latestReward, queryClient, slug]);
  const resolve = useMutation({
    mutationFn: ({ action, ids }: { action: "accept" | "reject"; ids: string[] }) => resolveRedemptions(slug, action, ids),
    onSettled: () => {
      setPicked([]);
      setConfirm(null);
      void queryClient.invalidateQueries({ queryKey: ["redemptions", slug] });
    },
  });
  if (!can)
    return (
      <p className="p-4 text-xs text-fog">
        {t("Moderator tools need a moderator or broadcaster role in this channel and the kick.com sign-in.")}
      </p>
    );
  if (queue.isPending) return <p className="p-4 text-center text-xs text-fog">{t("Loading…")}</p>;
  if (queue.error)
    return (
      <p role="alert" className="p-4 text-xs text-alert">
        {describeError(queue.error)}
      </p>
    );
  const items = queue.data ?? [];
  if (items.length === 0) return <p className="p-4 text-center text-xs text-fog">{t("No redemptions waiting.")}</p>;
  const selected = picked.filter((id) => items.some((r) => r.id === id));
  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((p) => p !== id) : [...selected, id]);
  const reject = (ids: string[]) => setConfirm(items.filter((r) => ids.includes(r.id)));
  const failedCount = resolve.data?.length ?? 0;
  const all = selected.length === items.length;
  return (
    <div>
      <div className="sticky top-0 z-10 flex min-h-11 items-center gap-2 border-b border-seam bg-graphite px-3.5 py-2">
        <label className="flex cursor-pointer items-center gap-2.5 text-xs text-mist">
          <input
            type="checkbox"
            checked={all}
            onChange={() => setPicked(all ? [] : items.map((r) => r.id))}
            aria-label={t("Select all")}
            className="size-3.5 accent-signal"
          />
          {selected.length > 0 ? t("{count} selected", { count: selected.length }) : t("Waiting: {count}", { count: items.length })}
        </label>
        {selected.length > 0 && (
          <span className="ml-auto flex gap-1.5">
            <Button
              size="sm"
              variant="primary"
              disabled={resolve.isPending}
              onClick={() => resolve.mutate({ action: "accept", ids: selected })}
            >
              <Check className="size-3.5" />
              {t("Complete")}
            </Button>
            <Button size="sm" disabled={resolve.isPending} onClick={() => reject(selected)}>
              <Undo2 className="size-3.5" />
              {t("Reject")}
            </Button>
          </span>
        )}
      </div>
      {(resolve.error || failedCount > 0) && (
        <p role="alert" className="border-b border-seam px-3.5 py-2 text-2xs text-alert">
          {resolve.error ? describeError(resolve.error) : t("Kick could not handle {count} of them.", { count: failedCount })}
        </p>
      )}
      <ul className="flex flex-col gap-2 p-2.5">
        {items.map((r) => {
          const on = selected.includes(r.id);
          return (
            <li
              key={r.id}
              className={cn(
                "flex flex-col gap-2 rounded-xl bg-raised/50 p-3 ring-1 transition-colors",
                on ? "ring-signal-line" : "ring-white/[0.05]",
              )}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(r.id)}
                  aria-label={r.user}
                  className="mt-0.5 size-3.5 shrink-0 accent-signal"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-paper">{r.user}</span>
                    <time dateTime={new Date(r.at).toISOString()} className="shrink-0 text-2xs text-fog">
                      {formatAgo(r.at, now)}
                    </time>
                  </span>
                  <span className="text-xs break-words text-mist">{r.reward}</span>
                </span>
              </div>
              {r.input && <p className="rounded-lg bg-ink/60 px-2.5 py-1.5 text-xs break-words text-paper">{r.input}</p>}
              <div className="flex justify-end gap-1.5">
                <Button size="sm" disabled={resolve.isPending} onClick={() => reject([r.id])} title={t("Reject and refund the points")}>
                  <Undo2 className="size-3.5" />
                  {t("Reject")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ action: "accept", ids: [r.id] })}
                >
                  <Check className="size-3.5" />
                  {t("Complete")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {confirm && (
        <RejectDialog
          items={confirm}
          busy={resolve.isPending}
          onCancel={() => setConfirm(null)}
          onConfirm={() => resolve.mutate({ action: "reject", ids: confirm.map((r) => r.id) })}
        />
      )}
    </div>
  );
}
