import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { t } from "@/i18n";
import { signIn, useSession } from "./session";
import { clearSessionLost, useSessionLost } from "./sessionLost";

/** Says that Kick ended the sign-in, with a way back in. Stays until the user acts: without it only missing follows give it away. */
export function SessionLostToast() {
  const lost = useSessionLost((s) => s.lost);
  const signingIn = useSession((s) => s.phase === "signing_in");
  if (!lost || signingIn) return null;
  return createPortal(
    <div
      role="alert"
      className="fixed top-16 left-1/2 z-[70] flex w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-raised p-4 shadow-2xl ring-1 ring-amber/30 motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-semibold text-paper">{t("Your Kick session ended")}</p>
        <p className="text-xs text-fog">{t("Sign in again to chat, follow channels and see your Kick follows.")}</p>
      </div>
      <Button variant="primary" onClick={() => void signIn()}>
        {t("Sign in again")}
      </Button>
      <Button variant="ghost" onClick={clearSessionLost}>
        {t("Close")}
      </Button>
    </div>,
    document.body,
  );
}
