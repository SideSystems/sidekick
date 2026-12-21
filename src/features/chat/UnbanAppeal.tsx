import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MailQuestion } from "lucide-react";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { getMyUnbanEligibility, sendUnbanRequest, UNBAN_REASON_MAX } from "@/kick/unofficial/unbanRequests";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { t } from "@/i18n";

/** Banned for good: ask the channel's moderators to be let back in, as kick.com's chat offers. Says so once a request is waiting. */
export function UnbanAppeal({ slug }: { slug: string }) {
  const channelId = useWebChannel(slug).data?.channelId;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const queryKey = ["unban-eligibility", channelId];
  const eligibility = useQuery({
    queryKey,
    queryFn: () => getMyUnbanEligibility(channelId!),
    enabled: channelId !== undefined,
    staleTime: 60_000,
  }).data;
  const send = useMutation({
    mutationFn: () => sendUnbanRequest(channelId!, reason),
    onSuccess: () => {
      setOpen(false);
      setReason("");
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey }),
  });

  if (eligibility === "PENDING")
    return (
      <p className="mb-2 flex items-center gap-1.5 rounded-lg bg-raised/70 px-2.5 py-1.5 text-2xs text-mist">
        <MailQuestion className="size-3.5 shrink-0 text-signal" />
        {t("Your unban request is waiting for the moderators.")}
      </p>
    );
  if (eligibility !== "ELIGIBLE") return null;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-2 flex w-full items-center gap-1.5 rounded-lg bg-raised/70 px-2.5 py-1.5 text-left text-2xs text-mist transition-colors hover:bg-raised hover:text-paper"
      >
        <MailQuestion className="size-3.5 shrink-0 text-signal" />
        {t("Ask to be unbanned")}
      </button>
    );
  const length = reason.trim().length;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (length > 0 && length <= UNBAN_REASON_MAX) send.mutate();
      }}
      className="mb-2 flex flex-col gap-2 rounded-xl border border-seam bg-raised/70 p-2.5"
    >
      <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-paper">
        <MailQuestion className="size-4 shrink-0 text-signal" />
        {t("Ask to be unbanned")}
      </p>
      <p className="text-2xs text-mist">{t("The moderators read it and decide. You can send one request.")}</p>
      <textarea
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        maxLength={UNBAN_REASON_MAX}
        rows={3}
        autoFocus
        aria-label={t("Why should you be unbanned?")}
        placeholder={t("Why should you be unbanned?")}
        className="resize-none rounded-lg border border-seam bg-ink px-2.5 py-1.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
      />
      {send.error && <p className="text-2xs text-alert">{describeError(send.error)}</p>}
      <div className="flex items-center justify-end gap-1.5">
        <span className="mr-auto text-2xs text-fog tabular">
          {length}/{UNBAN_REASON_MAX}
        </span>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          {t("Cancel")}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={length === 0 || send.isPending}>
          {t("Send request")}
        </Button>
      </div>
    </form>
  );
}
