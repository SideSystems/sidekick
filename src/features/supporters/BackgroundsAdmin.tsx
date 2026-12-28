import { useState, type ReactElement, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { supportError } from "./mySupport";
import { OwnBackground } from "./SupporterCard";

interface Row {
  id: string;
  status: "pending" | "approved";
  createdAt: string;
  kickUserId: number;
  name: string;
  /** How many people reported it. */
  reports: number;
}
type Decision = "approved" | "rejected" | "removed";

const KEY = ["backgrounds-admin"];
const PAGE = 12;

/** For admins only; the server checks it too. */
function useBackgrounds(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => call<Row[]>("supporters_background_pending"),
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    retry: false,
  });
}

/** Backgrounds an admin should look at: new ones and reported ones. */
export function useWaitingBackgrounds(admin: boolean): number {
  return useBackgrounds(admin).data?.filter((row) => row.status === "pending" || row.reports > 0).length ?? 0;
}

/** Supporters' own backgrounds: approve or reject new ones, take down those others see. */
export function BackgroundsAdmin(): ReactElement {
  const client = useQueryClient();
  const list = useBackgrounds(true);
  const [shown, setShown] = useState(PAGE);
  const decide = useMutation({
    mutationFn: (choice: { id: string; status: Decision }) => call("supporters_background_decide", choice),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
  const pending = list.data?.filter((row) => row.status === "pending") ?? [];
  const approved = (list.data?.filter((row) => row.status === "approved") ?? []).sort((a, b) => b.reports - a.reports);
  const button = (row: Row, status: Decision, label: string, main = false) => (
    <Button
      size="sm"
      variant={main ? "primary" : "secondary"}
      disabled={decide.isPending}
      onClick={() => decide.mutate({ id: row.id, status })}
    >
      {label}
    </Button>
  );
  const error = list.error ?? decide.error;
  return (
    <>
      <Section title={pending.length ? `${t("Backgrounds to approve")} · ${pending.length}` : t("Backgrounds to approve")}>
        {error && (
          <p role="alert" className="text-[0.8125rem] text-live">
            {supportError(error)}
          </p>
        )}
        {list.data && pending.length === 0 && <p className="text-[0.8125rem] text-fog">{t("No backgrounds are waiting.")}</p>}
        <Tiles>
          {pending.slice(0, PAGE).map((row) => (
            <Tile key={row.id} row={row}>
              {button(row, "rejected", t("Don't approve"))}
              {button(row, "approved", t("Approve"), true)}
            </Tile>
          ))}
        </Tiles>
      </Section>
      {approved.length > 0 && (
        <Section title={`${t("Backgrounds others see")} · ${approved.length}`}>
          <Tiles>
            {approved.slice(0, shown).map((row) => (
              <Tile key={row.id} row={row}>
                {row.reports > 0 && button(row, "approved", t("Keep"))}
                {button(row, "removed", t("Take down"), row.reports > 0)}
              </Tile>
            ))}
          </Tiles>
          {approved.length > shown && (
            <Button size="sm" className="self-start" onClick={() => setShown(shown + PAGE)}>
              {t("Show more")}
            </Button>
          )}
        </Section>
      )}
    </>
  );
}

function Tiles({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 empty:hidden">{children}</ul>;
}

/** The whole picture, not darkened as on the card, and with controls: nothing may hide in it, with "reduce motion" on either. */
function Tile({ row, children }: { row: Row; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg bg-white/[0.025] p-2 text-[0.8125rem]">
      <span className="relative block aspect-[570/428] overflow-hidden rounded-md bg-ink">
        <OwnBackground id={row.id} waiting={row.status === "pending"} controls />
      </span>
      <span className="flex items-baseline justify-between gap-2 px-0.5">
        <span className="truncate font-semibold text-paper">{row.name}</span>
        {row.reports > 0 ? (
          <span className="shrink-0 text-2xs text-live tabular">{t("Reports: {count}", { count: row.reports })}</span>
        ) : (
          <span className="shrink-0 text-2xs text-fog tabular">{new Date(row.createdAt).toLocaleDateString()}</span>
        )}
      </span>
      <span className="mt-auto flex gap-2">{children}</span>
    </li>
  );
}
