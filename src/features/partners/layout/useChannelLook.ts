/** The partner's background of their channel page and its chat, unless the viewer turned it off. */
import { updateSettings, useSettings } from "@/features/settings/settings";
import { paintPlace, type Paint } from "./paint";
import type { ChannelLook } from "./schema";
import { useChannelLayout } from "./useChannelLayout";

/** `plain`: the chat has no card of its own, so what the partner left at default lies right on the page. */
export function paintChannel({ page, chat }: ChannelLook, plain: boolean): { page?: Paint; chat?: Paint } {
  const painted = page && paintPlace(page);
  if (chat) return { page: painted, chat: paintPlace(chat, painted?.under) };
  return { page: painted, chat: plain && painted ? { ...painted, background: undefined } : undefined };
}

/** `shown` is undefined for a channel without any background. */
export function useChannelLook(slug: string): { look: ChannelLook; shown: boolean | undefined } {
  const layout = useChannelLayout(slug);
  const on = useSettings((s) => s.partnerBackgrounds && !s.partnerBackgroundsOff.includes(slug.toLowerCase()));
  const has = layout?.page !== undefined || layout?.chat !== undefined;
  return { look: has && on ? { page: layout.page, chat: layout.chat } : {}, shown: has ? on : undefined };
}

/** Turns the backgrounds off on this channel, or back on; after they were off everywhere, on means everywhere but the channels turned off. */
export function toggleChannelLook(slug: string): void {
  const key = slug.toLowerCase();
  const { partnerBackgrounds, partnerBackgroundsOff } = useSettings.getState();
  const others = partnerBackgroundsOff.filter((s) => s !== key);
  if (partnerBackgrounds && others.length === partnerBackgroundsOff.length) updateSettings({ partnerBackgroundsOff: [...others, key] });
  else updateSettings({ partnerBackgrounds: true, partnerBackgroundsOff: others });
}
