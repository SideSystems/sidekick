import { create } from "zustand";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { platform, useKickLogin } from "@/lib/platform";
import { noteSessionLost } from "./sessionLost";

/**
 * kick.com website session. Kick's website API (follows, follow/unfollow)
 * rejects OAuth tokens, so the unified in-app sign-in also captures this
 * session. The token itself stays in Rust; this only tracks whether it exists.
 */
interface KickSessionState {
  status: "unknown" | "disconnected" | "connected";
}

export const useKickSession = create<KickSessionState>(() => ({ status: "unknown" }));

export async function loadKickSession(): Promise<void> {
  const connected = await call<boolean>("kick_session_status").catch(() => false);
  useKickSession.setState({ status: connected ? "connected" : "disconnected" });
}

/** Asks the backend once, at startup, whether the kick.com sign-in is available here (see `useKickLogin`); a failed call leaves the default. */
export async function loadKickLoginAvailable(): Promise<void> {
  const available = await call<boolean>("kick_login_available").catch(() => null);
  if (available !== null) useKickLogin.setState({ available });
}

/** Whether a kick.com session can exist here, for non-React code; components use `useKickSessionPossible`. */
export function kickSessionPossible(): boolean {
  return useKickLogin.getState().available;
}

/** Whether a kick.com session can exist here: on Linux only when a browser can run the sign-in, so the UI otherwise explains why. */
export function useKickSessionPossible(): boolean {
  return useKickLogin((s) => s.available);
}

/**
 * What to tell the user while a sign-in waits for them: Windows signs in in an app window, Linux in the browser window the app
 * opened, and without the in-app sign-in (no browser found) the OAuth page sits in whatever browser the system opened.
 * `end` is the punctuation the caller's sentence takes; each variant is a literal so it can be translated.
 */
export function useFinishSigningInHint(end: "" | "." | "…"): string {
  const available = useKickSessionPossible();
  if (platform !== "linux")
    return {
      "": t("Finish signing in in the Kick window"),
      ".": t("Finish signing in in the Kick window."),
      "…": t("Finish signing in in the Kick window…"),
    }[end];
  if (available)
    return {
      "": t("Finish signing in in the browser window that opened"),
      ".": t("Finish signing in in the browser window that opened."),
      "…": t("Finish signing in in the browser window that opened…"),
    }[end];
  return {
    "": t("Finish signing in in your web browser"),
    ".": t("Finish signing in in your web browser."),
    "…": t("Finish signing in in your web browser…"),
  }[end];
}

/** Why follows don't sync on Linux with no browser installed to sign in with, where the UI elsewhere offers the in-app kick.com sign-in. */
export function noFollowsOnLinuxHint(): string {
  return t(
    "Following and follow/unfollow need Firefox or a Chromium-based browser installed, because Kick blocks sign-in inside the app's built-in browser.",
  );
}

/** For a feature that needs the kick.com session, on Linux in place of "Sign in to kick.com to …". */
export function noKickSessionOnLinuxHint(): string {
  return t(
    "Needs Firefox or a Chromium-based browser installed: Kick blocks sign-in inside the app's built-in browser, so the app has no kick.com session.",
  );
}

/** Called when a request reports the website session expired (Rust has already cleared it). */
export function markKickSessionExpired(): void {
  if (useKickSession.getState().status === "connected") noteSessionLost();
  useKickSession.setState({ status: "disconnected" });
}
