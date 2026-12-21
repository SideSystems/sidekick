import { useMemo } from "react";
import { emoteKey, type Emote } from "@/kick/emotes";
import { frequentlyUsed, useEmoteUsage } from "@/features/emotes/emoteUsage";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { EmotePicture } from "@/features/emotes/EmoteImage";
import { useSettings } from "@/features/settings/settings";
import { useSession } from "@/features/auth/session";
import { expandCopypasta, useChatPrefs } from "./chatPrefs";
import { useLiveChat } from "./liveChat";
import { insertIntoComposer, sendThroughComposer } from "./composerBus";
import { t } from "@/i18n";

/** Height of one row of the bar (an emote button) and the gap between rows. */
const ROW_PX = 28;
const GAP_PX = 4;

/**
 * Row above the composer: pinned copypastas (click sends, Shift+click puts it
 * in the composer to edit) and quick emotes — favourites, then most used.
 * It wraps into the chosen number of rows; what doesn't fit is cut off.
 */
export function QuickBar({ onEmote }: { onEmote(emote: Emote): void }) {
  const enabled = useSettings((s) => s.quickEmotes);
  const count = useSettings((s) => s.quickEmoteCount);
  const sendOnClick = useSettings((s) => s.sendOnQuickClick);
  const showFavorites = useSettings((s) => s.showFavoriteQuickEmotes);
  const showFrequent = useSettings((s) => s.showFrequentQuickEmotes);
  const rows = useSettings((s) => s.quickBarRows);
  const repeat = useSettings((s) => s.ctrlClickRepeat);
  const catalog = useCatalog();
  const favorites = useEmoteUsage((s) => s.favorites);
  const used = useEmoteUsage((s) => s.used);
  const pastas = useChatPrefs((s) => s.copypastas);
  const pinned = pastas.filter((p) => p.pinned);
  const channel = useLiveChat((s) => s.slug);
  const user = useSession((s) => s.user?.name ?? null);

  const emotes = useMemo(() => {
    if (!enabled) return [];
    const usable = new Map(catalog.usable.map((e) => [emoteKey(e), e]));
    const list: Emote[] = showFavorites ? favorites.flatMap((key) => usable.get(key) ?? []) : [];
    if (!showFrequent) return list;
    for (const emote of frequentlyUsed(catalog.usable, used, count)) {
      if (!list.some((e) => emoteKey(e) === emoteKey(emote))) list.push(emote);
    }
    return list.slice(0, favorites.length + count);
  }, [enabled, catalog, favorites, used, count, showFavorites, showFrequent]);

  if (emotes.length === 0 && pinned.length === 0) return null;

  return (
    <div
      className="mb-1.5 flex flex-wrap items-center gap-1 overflow-hidden"
      style={{ maxHeight: rows * ROW_PX + (rows - 1) * GAP_PX }}
      aria-label={t("Quick emotes and copypastas")}
    >
      {pinned.map((pasta) => (
        <button
          key={pasta.id}
          type="button"
          onClick={(e) => {
            const text = expandCopypasta(pasta.text, { channel, user });
            if (e.shiftKey) insertIntoComposer(text);
            else sendThroughComposer(text);
          }}
          title={t("{text}\n\nClick to send · Shift+click to edit first", { text: pasta.text })}
          data-tip-emotes
          className="inline-flex h-6 max-w-32 shrink-0 items-center rounded-md bg-raised px-2 text-2xs leading-none font-medium text-mist transition-colors duration-100 hover:bg-hover hover:text-paper"
        >
          <span className="truncate">{pasta.title || pasta.text}</span>
        </button>
      ))}
      {pinned.length > 0 && emotes.length > 0 && <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-seam" />}
      {emotes.map((emote) => (
        <button
          key={emoteKey(emote)}
          type="button"
          onClick={(e) => {
            // Ctrl+click: the emote several times in one message.
            if (e.ctrlKey) sendThroughComposer(Array.from({ length: repeat }, () => emote.name).join(" "));
            else if (sendOnClick && !e.shiftKey) sendThroughComposer(emote.name);
            else onEmote(emote);
          }}
          title={`${emote.name}

${sendOnClick ? "Click to send\nShift+click to add to the message" : t("Click to add to the message")}
Ctrl+click sends it ${repeat}×`}
          aria-label={emote.name}
          className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md px-0.5 transition-colors duration-100 hover:bg-hover"
        >
          <EmotePicture url={emote.url} alt="" box={{ width: 32, height: 24 }} className="max-h-6 max-w-8 object-contain" />
        </button>
      ))}
    </div>
  );
}
