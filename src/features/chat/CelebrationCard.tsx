import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PartyPopper } from "lucide-react";
import { Button } from "@/components/Button";
import { answerCelebration, type CelebrationAction } from "@/kick/unofficial/celebration";
import { describeError } from "@/kick/errors";
import type { ChannelMe, SubCelebration } from "@/kick/unofficial/kickEmotes";
import { t, tn } from "@/i18n";

const MAX_LENGTH = 500;

/**
 * The viewer's own sub anniversary, offered over the chat box as on kick.com: share it in chat with a message of their own,
 * put it off, or throw it away. Sharing posts under their name, which is why nothing happens until they press the button.
 */
export function CelebrationCard({ slug, chatroomId, celebration }: { slug: string; chatroomId: number; celebration: SubCelebration }) {
  const queryClient = useQueryClient();
  // After "later" it waits as a single line, and opens again on a click.
  const [open, setOpen] = useState(!celebration.deferred);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const months = tn(celebration.months, "{count} month", "{count} months");

  const answer = async (action: CelebrationAction) => {
    setBusy(true);
    setError(null);
    try {
      await answerCelebration(chatroomId, celebration.id, action);
      // Shared or thrown away: gone. Put off: kept, and shown small.
      queryClient.setQueryData<ChannelMe>(["channel-me", slug], (me) =>
        me ? { ...me, celebration: action.action === "defer" ? { ...celebration, deferred: true } : null } : me,
      );
      if (action.action === "defer") setOpen(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-2 flex items-center gap-1.5 rounded-lg bg-raised/70 px-2.5 py-1.5 text-left text-2xs text-mist transition-colors hover:bg-raised hover:text-paper"
      >
        <PartyPopper className="size-3.5 shrink-0 text-signal" />
        {t("Share your {amount} subscriber anniversary", { amount: months })}
      </button>
    );
  }

  return (
    <div className="mb-2 flex flex-col gap-2 rounded-xl border border-signal-line bg-raised/70 p-2.5">
      <p className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-paper">
        <PartyPopper className="size-4 shrink-0 text-signal" />
        {t("You've been subscribed for {amount}!", { amount: months })}
      </p>
      <p className="text-2xs text-mist">{t("Share your anniversary in chat, with a message if you like.")}</p>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value.slice(0, MAX_LENGTH))}
        rows={2}
        maxLength={MAX_LENGTH}
        placeholder={t("Add a message (optional)")}
        aria-label={t("Anniversary message")}
        className="resize-none rounded-lg border border-seam bg-ink px-2.5 py-1.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
      />
      {error && <p className="text-2xs text-alert">{error}</p>}
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          disabled={busy}
          onClick={() => void answer({ action: "consume", message: message.trim() || "🎉" })}
        >
          {t("Share")}
        </Button>
        <Button size="sm" disabled={busy} onClick={() => void answer({ action: "defer" })}>
          {t("Later")}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer({ action: "dismiss" })}>
          {t("Dismiss")}
        </Button>
      </div>
    </div>
  );
}
