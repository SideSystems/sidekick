import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { setChannelLayout } from "./layout/useChannelLayout";
import { setPartnerSwitchesLocal } from "./partners";
import { describeError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { channelHref, keyOf } from "@/lib/channelKey";
import { closeSettings } from "@/app/ui";
import { t } from "@/i18n";
import { Link } from "wouter";

interface Row {
  kickUserId: number;
  slug: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}
type Decision = "approved" | "rejected" | "revoked";

const PAGE_SIZE = 6;

/** Applications to approve or reject, and the partners to revoke. Shown to admins only (the server checks it too). */
export function PartnerAdmin() {
  const client = useQueryClient();
  const [pendingPage, setPendingPage] = useState(0);
  const [partnerFilter, setPartnerFilter] = useState("");
  const [partnerPage, setPartnerPage] = useState(0);

  const list = useQuery({
    queryKey: ["partner-admin"],
    queryFn: () => call<{ pending: Row[]; approved: Row[] }>("partners_pending"),
    retry: false,
  });
  const decide = useMutation({
    mutationFn: ({ kickUserId, status }: { kickUserId: number; status: Decision }) => call("partners_decide", { kickUserId, status }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["partner-admin"] });
      void client.invalidateQueries({ queryKey: ["partner-me"] });
      void client.invalidateQueries({ queryKey: ["partners"] });
    },
  });
  const reset = useMutation({
    mutationFn: (kickUserId: number) => call("partners_layout_reset", { kickUserId }),
    onSuccess: (_, kickUserId) => {
      setPartnerSwitchesLocal(kickUserId, { blerpName: null });
      return setChannelLayout(client, kickUserId, null);
    },
  });
  const busy = decide.isPending;
  const pending = list.data?.pending ?? [];
  const approved = list.data?.approved ?? [];

  const filteredApproved = useMemo(() => {
    const q = partnerFilter.trim().toLowerCase();
    if (!q) return approved;
    return approved.filter((row) => row.name.toLowerCase().includes(q) || row.slug.toLowerCase().includes(q));
  }, [approved, partnerFilter]);

  const pendingPages = Math.max(1, Math.ceil(pending.length / PAGE_SIZE));
  const safePendingPage = Math.min(pendingPage, pendingPages - 1);
  const shownPending = pending.slice(safePendingPage * PAGE_SIZE, (safePendingPage + 1) * PAGE_SIZE);

  const partnerPages = Math.max(1, Math.ceil(filteredApproved.length / PAGE_SIZE));
  const safePartnerPage = Math.min(partnerPage, partnerPages - 1);
  const shownApproved = filteredApproved.slice(safePartnerPage * PAGE_SIZE, (safePartnerPage + 1) * PAGE_SIZE);

  return (
    <>
      <Section title={pending.length ? `${t("Applications")} · ${pending.length}` : t("Applications")}>
        {list.error && <p className="text-[0.8125rem] text-live">{describeError(list.error)}</p>}
        {reset.error && <p className="text-[0.8125rem] text-live">{describeError(reset.error)}</p>}
        {decide.error && <p className="text-[0.8125rem] text-live">{describeError(decide.error)}</p>}
        {list.data && pending.length === 0 && <p className="text-[0.8125rem] text-fog">{t("No applications are waiting.")}</p>}
        {shownPending.map((row) => (
          <Person key={row.kickUserId} row={row}>
            <Button size="sm" disabled={busy} onClick={() => decide.mutate({ kickUserId: row.kickUserId, status: "rejected" })}>
              {t("Reject")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => decide.mutate({ kickUserId: row.kickUserId, status: "approved" })}
            >
              {t("Approve")}
            </Button>
          </Person>
        ))}
        {pendingPages > 1 && (
          <Pager page={safePendingPage} pages={pendingPages} total={pending.length} pageSize={PAGE_SIZE} onPage={setPendingPage} />
        )}
      </Section>
      {approved.length > 0 && (
        <Section title={`${t("Partners")} · ${approved.length}`}>
          {approved.length > PAGE_SIZE && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fog" />
              <input
                type="text"
                value={partnerFilter}
                onChange={(e) => {
                  setPartnerFilter(e.target.value);
                  setPartnerPage(0);
                }}
                placeholder={t("Filter partners")}
                aria-label={t("Filter partners")}
                className="h-8 w-full rounded-lg border border-seam bg-ink pr-8 pl-8 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
              />
              {partnerFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setPartnerFilter("");
                    setPartnerPage(0);
                  }}
                  aria-label={t("Clear")}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-fog hover:bg-hover hover:text-paper"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}
          {shownApproved.length === 0 ? (
            <p className="text-xs text-fog">{t("No matching partners.")}</p>
          ) : (
            shownApproved.map((row) => (
              <Person key={row.kickUserId} row={row}>
                <ConfirmButton
                  label={t("Delete blocks")}
                  confirm={t("Really delete?")}
                  disabled={reset.isPending}
                  onConfirm={() => reset.mutate(row.kickUserId)}
                />
                <ConfirmButton
                  label={t("Remove")}
                  confirm={t("Really remove?")}
                  disabled={busy}
                  onConfirm={() => decide.mutate({ kickUserId: row.kickUserId, status: "revoked" })}
                />
              </Person>
            ))
          )}
          {partnerPages > 1 && (
            <Pager
              page={safePartnerPage}
              pages={partnerPages}
              total={filteredApproved.length}
              pageSize={PAGE_SIZE}
              onPage={setPartnerPage}
            />
          )}
        </Section>
      )}
    </>
  );
}

function Pager({
  page,
  pages,
  total,
  pageSize,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  onPage(next: number): void;
}) {
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="flex items-center justify-between gap-2 pt-1 text-xs text-fog">
      <span className="tabular">{t("{from}–{to} of {total}", { from, to, total })}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
          aria-label={t("Previous page")}
          title={t("Previous page")}
          className="inline-flex size-7 items-center justify-center rounded-md bg-white/[0.04] text-mist transition-colors hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-[3.25rem] text-center font-medium text-paper tabular">
          {page + 1} / {pages}
        </span>
        <button
          type="button"
          disabled={page >= pages - 1}
          onClick={() => onPage(page + 1)}
          aria-label={t("Next page")}
          title={t("Next page")}
          className="inline-flex size-7 items-center justify-center rounded-md bg-white/[0.04] text-mist transition-colors hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}

function Person({ row, children }: { row: Row; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-white/[0.025] px-3 py-2.5 text-[0.8125rem]">
      <Avatar src={row.avatarUrl} name={row.name} size={32} />
      <div className="min-w-0 flex-1">
        <Link
          href={channelHref(keyOf({ slug: row.slug }))}
          onClick={closeSettings}
          className="block truncate font-semibold text-paper hover:underline"
        >
          {row.name}
        </Link>
        <span className="text-2xs text-fog tabular">{new Date(row.createdAt).toLocaleDateString()}</span>
      </div>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

/** Two clicks: removing a partner takes their badge and Home spot away for everyone, and a reset deletes their blocks for good. */
function ConfirmButton({ label, confirm, disabled, onConfirm }: { label: string; confirm: string; disabled: boolean; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  return (
    <Button
      size="sm"
      variant={armed ? "primary" : "secondary"}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
    >
      {armed ? confirm : label}
    </Button>
  );
}
