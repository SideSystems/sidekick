import { create } from "zustand";
import { call } from "@/lib/ipc";
import { defaultSignInVia } from "@/lib/platform";
import { toKickError, type KickError } from "@/kick/errors";
import { getCurrentUser } from "@/kick/official/users";
import { loadKickSession } from "./kickSession";
import { clearSessionLost, noteSessionLost } from "./sessionLost";
import { showSignInWelcome } from "./welcomeStore";
import type { KickUser } from "@/kick/types";

/**
 * - `setup`: no Kick app credentials yet (first run).
 * - `signed_out`: credentials present; public data works through an app token.
 * - `restoring`: a saved session exists but couldn't be verified yet (e.g. offline).
 */
export type SessionPhase = "booting" | "setup" | "signed_out" | "signing_in" | "restoring" | "signed_in";

interface SessionState {
  phase: SessionPhase;
  user: KickUser | null;
  clientId: string | null;
  /** This build ships with its own Kick app: users only sign in. */
  builtinApp: boolean;
  /** The user entered their own Kick app (replacing the built-in one, if any). */
  customApp: boolean;
  redirectUri: string;
  error: KickError | null;
}

interface AuthStatus {
  credentialsConfigured: boolean;
  clientId: string | null;
  builtinApp: boolean;
  customApp: boolean;
  hasSession: boolean;
  redirectUri: string;
}

const RESTORE_RETRY_MS = 15_000;

export const useSession = create<SessionState>(() => ({
  phase: "booting",
  user: null,
  clientId: null,
  builtinApp: false,
  customApp: false,
  redirectUri: "",
  error: null,
}));

let restoreTimer: ReturnType<typeof setTimeout> | undefined;
/** The restore that may still change the state; an older one still waiting for an answer may not. */
let restoreRun = 0;

/** Finished sign-outs: a sign-in that one has overtaken may not change the state either. */
let signOuts = 0;

/** Ends a restore that is waiting or running and returns the number of the next one. */
function endRestore(): number {
  clearTimeout(restoreTimer);
  restoreRun += 1;
  return restoreRun;
}

/** Whether the backend has dropped the Kick sign-in. An `unauthorized` alone does not say so. */
async function signInGone(): Promise<boolean> {
  const status = await call<AuthStatus>("auth_status").catch(() => null);
  return status !== null && !status.hasSession;
}

async function restore(): Promise<void> {
  const run = endRestore();
  try {
    const restored = await call<boolean>("auth_restore");
    const user = restored ? await getCurrentUser() : null;
    if (run !== restoreRun) return;
    useSession.setState({ phase: user ? "signed_in" : "signed_out", user, error: null });
    // Only called with a saved session: `false` means Kick refused it.
    if (!user) noteSessionLost();
  } catch (error) {
    const kickError = toKickError(error);
    const gone = kickError.kind === "unauthorized" && (await signInGone());
    if (run !== restoreRun) return;
    if (gone) {
      useSession.setState({ phase: "signed_out", user: null, error: null });
      noteSessionLost();
      return;
    }
    // Keep the saved session and try again; the app stays usable meanwhile.
    useSession.setState({ phase: "restoring", error: kickError });
    restoreTimer = setTimeout(() => void restore(), RESTORE_RETRY_MS);
  }
}

export async function bootSession(): Promise<void> {
  const status = await call<AuthStatus>("auth_status");
  useSession.setState({
    clientId: status.clientId,
    builtinApp: status.builtinApp,
    customApp: status.customApp,
    redirectUri: status.redirectUri,
  });
  if (!status.credentialsConfigured) {
    useSession.setState({ phase: "setup" });
    return;
  }
  if (!status.hasSession) {
    useSession.setState({ phase: "signed_out" });
    return;
  }
  await restore();
}

export async function signIn(via: "app" | "browser" = defaultSignInVia()): Promise<void> {
  const before = useSession.getState().phase;
  let accepted = false;
  let outs = signOuts;
  endRestore();
  useSession.setState({ phase: "signing_in", error: null });
  try {
    // In-app kick.com window: one login gives both the OAuth token and the
    // website session (follows). The system browser is a fallback without follows.
    await call(via === "app" ? "auth_sign_in" : "auth_sign_in_browser");
    accepted = true;
    // A sign-out before this point is older than the new sign-in.
    outs = signOuts;
    clearSessionLost();
    const user = await getCurrentUser();
    if (outs !== signOuts) return;
    useSession.setState({ phase: "signed_in", user, error: null });
    await loadKickSession();
    if (outs === signOuts) showSignInWelcome(user.name);
  } catch (error) {
    if (outs !== signOuts) return;
    const kickError = toKickError(error);
    const shown = kickError.kind === "auth_cancelled" ? null : kickError;
    // A sign-in is saved: the new one, whose profile did not load, or the one from before, which still stands.
    if (accepted || before === "signed_in" || before === "restoring") {
      await Promise.all([restore(), loadKickSession()]);
      if (shown && !accepted) useSession.setState({ error: shown });
      return;
    }
    useSession.setState({ phase: "signed_out", error: shown });
  }
}

export function cancelSignIn(): void {
  void call("auth_cancel_sign_in");
}

/** Runs a command that signs the user out. A restore must not answer meanwhile: it would report the session as lost. */
async function callSigningOut(command: "auth_sign_out" | "app_credentials_clear"): Promise<void> {
  endRestore();
  try {
    await call(command);
    // Also one that a sign-in started meanwhile.
    endRestore();
    signOuts += 1;
  } catch (error) {
    // Still signed in: a restore that was ended above has to go on.
    if (useSession.getState().phase === "restoring") void restore();
    throw error;
  }
}

export async function signOut(): Promise<void> {
  await callSigningOut("auth_sign_out");
  useSession.setState({ phase: "signed_out", user: null, error: null });
  await loadKickSession();
  clearSessionLost();
}

export async function saveAppCredentials(clientId: string, clientSecret: string): Promise<void> {
  await call("app_credentials_save", { clientId, clientSecret });
  endRestore();
  useSession.setState({ phase: "signed_out", clientId: clientId.trim(), customApp: true, error: null });
}

/** Forgets the user's own Kick app; a build with a built-in one falls back to it, otherwise setup returns. */
export async function clearAppCredentials(): Promise<void> {
  await callSigningOut("app_credentials_clear");
  clearSessionLost();
  const status = await call<AuthStatus>("auth_status");
  useSession.setState({
    phase: status.credentialsConfigured ? "signed_out" : "setup",
    user: null,
    clientId: status.clientId,
    customApp: status.customApp,
    error: null,
  });
}

/**
 * Called when any request reports `unauthorized`. Twitch, the partners and a missing permission report it too, so the backend is
 * asked whether the Kick sign-in is really gone. Returns `true` only on the signed-in → signed-out transition, so callers can
 * refetch exactly once.
 */
export async function handleUnauthorized(): Promise<boolean> {
  if (useSession.getState().phase !== "signed_in") return false;
  const run = restoreRun;
  // A sign-in or sign-out during the question makes its answer out of date.
  if (!(await signInGone()) || run !== restoreRun || useSession.getState().phase !== "signed_in") return false;
  useSession.setState({ phase: "signed_out", user: null });
  noteSessionLost();
  return true;
}
