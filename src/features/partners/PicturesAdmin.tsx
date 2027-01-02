import { useState, type ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { describeError } from "@/kick/errors";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { pictureVar, useOwnPictures } from "./layout/pictures";

interface Row {
  id: string;
  kind: "icon" | "picture";
  status: "pending" | "approved";
  createdAt: string;
  name: string;
}

const KEY = ["partner-pictures-admin"];
const PAGE = 12;

/** For admins only; the server checks it too. */
function usePictures(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => call<Row[]>("partners_media_pending"),
    enabled,
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    retry: false,
  });
}

export const useWaitingPictures = (admin: boolean): number =>
  usePictures(admin).data?.filter((row) => row.status === "pending").length ?? 0;

/** The pictures partners put on their channels: approve or reject new ones, take down those viewers see. */
export function PicturesAdmin(): ReactElement {
  const client = useQueryClient();
  const list = usePictures(true);
  const [shown, setShown] = useState(PAGE);
  const decide = useMutation({
    mutationFn: (choice: { id: string; status: "approved" | "rejected" }) => call("partners_media_decide", choice),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
  const pending = list.data?.filter((row) => row.status === "pending") ?? [];
  const approved = list.data?.filter((row) => row.status === "approved") ?? [];
  const waiting = pending.slice(0, PAGE);
  const seen = approved.slice(0, shown);
  useOwnPictures(
    [...waiting, ...seen].map((row) => row.id),
    waiting.map((row) => row.id),
  );
  const button = (row: Row, status: "approved" | "rejected", label: string, main = false) => (
    <Button
      size="sm"
      variant={main ? "primary" : "secondary"}
      disabled={decide.isPending}
      onClick={() => decide.mutate({ id: row.id, status })}
    >
      {label}
    </Button>
  );
  const tiles = (rows: Row[], buttons: (row: Row) => ReactElement) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 empty:hidden">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-col gap-2 rounded-lg bg-white/[0.025] p-2 text-[0.8125rem]">
          {/* The whole picture: nothing may hide outside of a cut. */}
          <span
            role="img"
            aria-label={row.kind === "icon" ? t("Icon") : t("Picture")}
            className="block aspect-video rounded-md bg-raised"
            style={{ background: `${pictureVar(`own:${row.id}`)} center / contain no-repeat var(--color-raised)` }}
          />
          <span className="flex items-baseline justify-between gap-2 px-0.5">
            <span className="truncate font-semibold text-paper">{row.name}</span>
            <span className="shrink-0 text-2xs text-fog tabular">{new Date(row.createdAt).toLocaleDateString()}</span>
          </span>
          <span className="mt-auto flex gap-2">{buttons(row)}</span>
        </li>
      ))}
    </ul>
  );
  const error = list.error ?? decide.error;
  return (
    <>
      <Section title={pending.length ? `${t("Partners' pictures to approve")} · ${pending.length}` : t("Partners' pictures to approve")}>
        {error && (
          <p role="alert" className="text-[0.8125rem] text-live">
            {describeError(error)}
          </p>
        )}
        {list.data && pending.length === 0 && <p className="text-[0.8125rem] text-fog">{t("No pictures are waiting.")}</p>}
        {tiles(waiting, (row) => (
          <>
            {button(row, "rejected", t("Don't approve"))}
            {button(row, "approved", t("Approve"), true)}
          </>
        ))}
      </Section>
      {approved.length > 0 && (
        <Section title={`${t("Partners' pictures viewers see")} · ${approved.length}`}>
          {tiles(seen, (row) => button(row, "rejected", t("Take down")))}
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
