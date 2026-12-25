/**
 * Pages of twitch.tv in app windows with a sign-in of their own (src-tauri/src/twitch_web.rs): Twitch counts drops only for viewers
 * signed in on its site, and shows progress and claiming only there. On Linux they open in the browser.
 */
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { openExternal } from "@/lib/open";
import { platform } from "@/lib/platform";
import { parseTwitchInventory, type TwitchDropCampaign } from "./drops";

/** The viewer's drops in progress; null when nobody is signed in to twitch.tv in the app's windows. Loads a page, so it takes seconds. */
export async function getTwitchInventory(): Promise<TwitchDropCampaign[] | null> {
  const raw = await call<unknown>("read_twitch_inventory");
  return raw === null ? null : parseTwitchInventory(raw);
}

/** A channel's content warning, in Twitch's words. */
export interface DropsWarning {
  login: string;
  text: string[];
}

/** The channel Twitch counts toward drops now, and what it needs from the user first: signing in, or confirming its content warning. */
export const useDropCollecting = create<{ login: string | null; signedOut: boolean; warning: DropsWarning | null }>(() => ({
  login: null,
  signedOut: false,
  warning: null,
}));

/** Resolves once the window is closed (on Linux, once the browser was asked). */
export async function openTwitchInventory(): Promise<void> {
  if (platform === "linux") return openExternal("https://www.twitch.tv/drops/inventory");
  await call("open_twitch_inventory");
  // The user may have signed in there.
  useDropCollecting.setState({ signedOut: false });
}

/**
 * The content warnings the user confirmed, by login: what the stream was labelled with then. Twitch asks again each time a channel is
 * opened, so they are kept until the app closes.
 */
export const useConfirmedWarnings = create<Record<string, string>>(() => ({}));

export const warningKey = (labels: readonly string[]) => labels.join("|");

/** The user has read the warning and wants to watch; collecting drops is tried (again) with that answer. */
export function confirmWarning(login: string, labels: readonly string[]): void {
  useConfirmedWarnings.setState({ [login]: warningKey(labels) });
  useDropCollecting.setState({ warning: null });
}

let asked = 0;

/**
 * Has Twitch count watching `login` toward drops (a hidden page of twitch.tv, twitch_web.rs), or nothing any more with null. `labels` are
 * the stream's content warnings now, undefined while unknown: only a warning confirmed for the same ones is confirmed there too. False
 * when it did not start and is worth another try.
 */
export async function collectDrops(login: string | null, labels?: readonly string[]): Promise<boolean> {
  const mine = ++asked;
  if (login === null) useDropCollecting.setState({ login: null });
  const answer = await call<"collecting" | "failed" | "signed_out" | { warning: string[] }>("collect_twitch_drops", {
    login,
    confirmed: login !== null && labels !== undefined && useConfirmedWarnings.getState()[login] === warningKey(labels),
  }).catch(() => null);
  if (mine !== asked || login === null) return true;
  useDropCollecting.setState({
    login: answer === "collecting" ? login : null,
    signedOut: answer === "signed_out",
    warning: answer !== null && typeof answer === "object" ? { login, text: answer.warning } : null,
  });
  return answer !== null && answer !== "failed";
}
