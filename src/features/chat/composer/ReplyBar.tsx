import { CornerUpLeft } from "lucide-react";
import { X } from "@/components/animate-ui/icons/x";
import { t } from "@/i18n";
import { cancelReply } from "../composerBus";

/** The message being answered, above the box. */
export function ReplyBar({ username, text }: { username: string; text: string }) {
  return (
    <div data-chat-reply className="mb-1.5 flex items-center gap-2 rounded-lg bg-raised/70 py-1 pr-1 pl-2.5 text-2xs text-fog">
      <CornerUpLeft className="size-3.5 shrink-0 text-signal" />
      <p className="min-w-0 flex-1 truncate">
        {t("Replying to")} <span className="font-semibold text-paper">@{username}</span>
        <span className="text-fog">: {text}</span>
      </p>
      <button
        type="button"
        onClick={cancelReply}
        aria-label={t("Cancel reply")}
        title={t("Cancel reply (Esc)")}
        className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
      >
        <X animateOnHover animateOnTap className="size-3.5" />
      </button>
    </div>
  );
}
