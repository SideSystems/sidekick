/**
 * Twitch sign-in (device code flow, see src-tauri/src/twitch.rs). Independent of the Kick session: signing in or out of one never
 * touches the other.
 */
import { create } from "zustand";
import { openExternal } from "@/lib/open";
import { call } from "@/lib/ipc";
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

/** Shows the code, opens twitch.tv/activate and waits for the user to confirm it there. */
export async function startTwitchSignIn(): Promise<void> {
  const mine = ++attempt;
  try {
    const start = await call<DeviceStart>("twitch_device_start");
    useTwitchSession.setState({ phase: "pending", userCode: start.user_code, verificationUri: start.verification_uri }, true);
    void openExternal(start.verification_uri).catch(() => undefined);
    const deadline = Date.now() + start.expires_in * 1000;
    while (mine === attempt && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(start.interval, 0) * 1000));
      if (mine !== attempt) return;
      const user = await call<TwitchUser | null>("twitch_device_poll", { deviceCode: start.device_code });
      if (user) return signedIn(user);
    }
    if (mine === attempt) giveUp(mine, "timeout");
  } catch (error) {
    if (mine === attempt) giveUp(mine, toKickError(error).kind);
  }
}

export function cancelTwitchSignIn(): void {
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
