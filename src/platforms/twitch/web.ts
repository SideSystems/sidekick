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

/** The channel playing in the Twitch window, while it is open. */
export const useTwitchWindow = create<{ watching: string | null }>(() => ({ watching: null }));

/** Resolves once the window is closed (on Linux, once the browser was asked). */
export async function openTwitchInventory(): Promise<void> {
  if (platform === "linux") return openExternal("https://www.twitch.tv/drops/inventory");
  await call("open_twitch_inventory");
}

let opened = 0;

/** Plays the channel on twitch.tv itself. Resolves as `openTwitchInventory` does. */
export async function watchOnTwitch(login: string): Promise<void> {
  if (platform === "linux") return openExternal(`https://www.twitch.tv/${login}`);
  const mine = ++opened;
  useTwitchWindow.setState({ watching: login });
  try {
    await call("open_twitch_stream", { login });
  } finally {
    // Another channel may have taken the window over since.
    if (mine === opened) useTwitchWindow.setState({ watching: null });
  }
}
