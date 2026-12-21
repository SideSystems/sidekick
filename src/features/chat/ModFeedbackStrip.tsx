import { ShieldAlert } from "lucide-react";
import { Check } from "@/components/animate-ui/icons/check";
import { X } from "@/components/animate-ui/icons/x";
import { cn } from "@/lib/cn";
import { dismissModFeedback, useModFeedback } from "./modFeedback";
import { t } from "@/i18n";

/** Above the message box: what a moderation action did, or why Kick refused it. */
export function ModFeedbackStrip() {
  const feedback = useModFeedback((s) => s.current);
  if (!feedback) return null;
  const error = feedback.kind === "error";
  return (
    <p
      key={feedback.id}
      role={error ? "alert" : "status"}
      className={cn(
        "mx-3 mb-1 flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-2xs motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]",
        error ? "bg-alert/15 text-alert" : "bg-signal-soft text-signal",
      )}
    >
      {error ? <ShieldAlert className="mt-px size-3 shrink-0" /> : <Check animateOnHover animateOnTap className="mt-px size-3 shrink-0" />}
      <span className="min-w-0 flex-1 break-words">{feedback.text}</span>
      {feedback.undo && (
        <button
          type="button"
          onClick={() => {
            const { run } = feedback.undo!;
            dismissModFeedback();
            run();
          }}
          className="shrink-0 rounded-md bg-signal/20 px-1.5 font-semibold transition-colors hover:bg-signal/30"
        >
          {t(feedback.undo.label)}
        </button>
      )}
      <button
        type="button"
        onClick={dismissModFeedback}
        aria-label={t("Dismiss")}
        className="shrink-0 opacity-70 transition-opacity hover:opacity-100"
      >
        <X animateOnHover animateOnTap className="size-3" />
      </button>
    </p>
  );
}
