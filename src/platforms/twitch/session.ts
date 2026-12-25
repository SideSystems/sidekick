/**
 * Twitch sign-in (device code flow, see src-tauri/src/twitch.rs). Independent of the Kick session: signing in or out of one never
 * touches the other.
 */
import { create } from "zustand";
import { openExternal } from "@/lib/open";
import { call } from "@/lib/ipc";
import { platform } from "@/lib/platform";
import { toKickError } from "@/kick/errors";

interface TwitchUser {
  login: string;
  user_id: string;
  scopes?: string[];
}

interface DeviceStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type TwitchSession =
  | { phase: "signed-out"; error?: string }
  | { phase: "pending"; userCode: string; verificationUri: string }
  | { phase: "signed-in"; login: string; userId: string; scopes?: readonly string[] };

export const useTwitchSession = create<TwitchSession>(() => ({ phase: "signed-out" }));

/** Bumped by cancel or a new start, so an old poll loop stops. */
let attempt = 0;

function signedIn(user: TwitchUser): void {
  useTwitchSession.setState({ phase: "signed-in", login: user.login, userId: user.user_id, scopes: user.scopes ?? [] }, true);
}

/** Whether the sign-in allows this. Asking Helix without the scope ends in a 401, which signs the user out, so check first. */
export function useTwitchScope(scope: string): boolean {
  return useTwitchSession((s) => s.phase === "signed-in" && (s.scopes?.includes(scope) ?? false));
}

/** A sign-in that did not finish: shows signed out, or the session from before when this was signing in again for more permissions. */
function giveUp(mine: number, error?: string): void {
  const signedOut = () => useTwitchSession.setState({ phase: "signed-out", ...(error ? { error } : {}) }, true);
  // Still signed in when it failed before showing a code. Saying signed out would clear the synced follows.
  if (useTwitchSession.getState().phase !== "signed-in") signedOut();
  void call<TwitchUser | null>("twitch_session")
    .then((user) => {
      if (mine === attempt) user ? signedIn(user) : signedOut();
    })
    .catch(() => undefined);
}

/** "none": Twitch has no session for this app (never signed in, or the stored one was revoked); "error": could not tell (offline). */
export async function restoreTwitchSession(): Promise<"signed-in" | "none" | "error"> {
  try {
    const user = await call<TwitchUser | null>("twitch_session");
    if (!user) return "none";
    signedIn(user);
    return "signed-in";
  } catch {
    return "error";
  }
}

/**
 * Opens the page to confirm the code in the app's own Twitch window, whose twitch.tv sign-in the drops use too (web.ts), so signing in
 * once is enough. Resolves when that window is closed; never when it had to be the browser, as always on Linux.
 */
async function confirmOnTwitch(uri: string): Promise<void> {
  try {
    if (platform !== "linux") return await call("open_twitch_sign_in", { uri });
  } catch {
    // The browser does as well, only the drops then ask for their own sign-in.
  }
  void openExternal(uri).catch(() => undefined);
  return new Promise(() => undefined);
}

const closeWindow = () => void call("close_twitch_sign_in").catch(() => undefined);

/** Shows the code, opens twitch.tv/activate and waits for the user to confirm it there. */
export async function startTwitchSignIn(): Promise<void> {
  const mine = ++attempt;
  try {
    const start = await call<DeviceStart>("twitch_device_start");
    useTwitchSession.setState({ phase: "pending", userCode: start.user_code, verificationUri: start.verification_uri }, true);
    let closed = false;
    void confirmOnTwitch(start.verification_uri).then(() => (closed = true));
    const deadline = Date.now() + start.expires_in * 1000;
    while (mine === attempt && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(start.interval, 0) * 1000));
      if (mine !== attempt) return;
      // Asked once more after the window was closed: the code may have been confirmed just before.
      const last = closed;
      const user = await call<TwitchUser | null>("twitch_device_poll", { deviceCode: start.device_code });
      // Cancelled meanwhile: the window may belong to a newer attempt.
      if (mine !== attempt) return;
      if (user) {
        closeWindow();
        return signedIn(user);
      }
      if (last) return giveUp(mine);
    }
    if (mine === attempt) {
      closeWindow();
      giveUp(mine, "timeout");
    }
  } catch (error) {
    if (mine === attempt) {
      closeWindow();
      giveUp(mine, toKickError(error).kind);
    }
  }
}

export function cancelTwitchSignIn(): void {
  closeWindow();
  giveUp(++attempt);
}

export async function signOutTwitch(): Promise<void> {
  attempt += 1;
  await call("twitch_sign_out").catch(() => undefined);
  useTwitchSession.setState({ phase: "signed-out" }, true);
}

/** A Helix GET as the signed-in user. When Twitch no longer accepts the session, the app shows Twitch as signed out. */
export async function helix(path: string, query: Array<[string, string]>): Promise<unknown> {
  try {
    return await call<unknown>("twitch_helix", { path, query });
  } catch (error) {
    if (toKickError(error).kind === "unauthorized") useTwitchSession.setState({ phase: "signed-out" }, true);
    throw error;
  }
}
