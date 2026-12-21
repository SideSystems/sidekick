import { create } from "zustand";
import { slugOf } from "@/lib/slug";
import { updateSettings, useSettings } from "@/features/settings/settings";

/** How many channels besides the streamer's own SideChat holds open; each keeps its own connection to chat. */
export const MAX_EXTRA_TABS = 8;

/**
 * What someone typed for a channel ("@RiverCat", " Some_Name "), as the channel's slug, or null when it cannot be one. Kick's slugs are
 * lowercase letters, digits and dashes (an underscore in a username becomes a dash).
 */
export function channelSlugFrom(input: string): string | null {
  const slug = slugOf(input.trim().replace(/^@/, ""));
  return /^[a-z0-9-]{1,40}$/.test(slug) ? slug : null;
}

/** The tabs in order: the streamer's own channel first, then the others, each once. */
export function tabsOf(own: string, extra: readonly string[]): string[] {
  const seen = new Set([own.toLowerCase()]);
  const rest = extra.filter((slug) => !seen.has(slug) && seen.add(slug));
  return [own, ...rest];
}

export function addTab(slug: string): void {
  const tabs = useSettings.getState().sideChatTabs;
  if (tabs.includes(slug) || tabs.length >= MAX_EXTRA_TABS) return;
  updateSettings({ sideChatTabs: [...tabs, slug] });
}

export function removeTab(slug: string): void {
  updateSettings({ sideChatTabs: useSettings.getState().sideChatTabs.filter((s) => s !== slug) });
  useSideChatUnread.setState((s) => {
    const { [slug]: _gone, ...rest } = s.counts;
    return { counts: rest };
  });
}

/** Messages that came in while a tab was not the one shown, by channel. */
export const useSideChatUnread = create<{ counts: Record<string, number> }>(() => ({ counts: {} }));

export function setUnread(slug: string, count: number): void {
  if ((useSideChatUnread.getState().counts[slug] ?? 0) === count) return;
  useSideChatUnread.setState((s) => ({ counts: { ...s.counts, [slug]: count } }));
}
