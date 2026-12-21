import { memo } from "react";
import type { ChatMessage } from "@/kick/types";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { useClock } from "./clockFormat";
import { t } from "@/i18n";

const LOOK = {
  added: {
    get label() {
      return t("Emote added");
    },
    color: "#53fc18",
  },
  removed: {
    get label() {
      return t("Emote removed");
    },
    color: "#ff5c5c",
  },
  renamed: {
    get label() {
      return t("Emote renamed");
    },
    color: "#f5b942",
  },
} as const;

/** The 7TV mark (their favicon, 7tv.app/favicon.svg). */
export function SevenTvMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="8 24 108.2 80" className={className}>
      <path d="M90.986 45.953L95.9196 37.3498L98.584 32.801L93.65 24.1978V24H67.3036L77.1712 41.2064L79.9344 45.953H90.986Z" />
      <path d="M36.6158 103.703L66.2184 52.0842L69.8692 45.7554L60.0016 28.549L57.2388 24.099H15.598L10.6642 32.7022L8 37.251L12.9338 45.8542V46.052H44.5098L19.841 89.068L16.3874 95.1992L21.3212 103.802V104H36.6158" />
      <path d="M77.862 103.703H92.9592L112.694 69.29L116.148 63.357L111.214 54.7538V54.556H96.0184L86.1508 71.7624L85.46 73.048L75.5924 55.8415L74.902 54.556L65.0344 71.7624L62.2716 76.5088L77.0728 102.318L77.862 103.703Z" />
    </svg>
  );
}

/** The 7TV mark as a colourless watermark on the card's right. */
function SevenTvWatermark() {
  return <SevenTvMark className="pointer-events-none absolute top-1/2 right-3 h-[80%] -translate-y-1/2 fill-white opacity-[0.07]" />;
}

/** A 7TV emote of the channel was added, removed or renamed: a card in the action's colour, so it stands out from the messages. */
export const EmoteChangeRow = memo(function EmoteChangeRow({ message, showTimestamp }: { message: ChatMessage; showTimestamp: boolean }) {
  const clock = useClock();
  const change = message.emoteChange;
  if (!change) return null;
  const { label, color } = LOOK[change.action];
  return (
    <div className="px-2" style={{ paddingBlock: "var(--sc-gap, 4px)" }}>
      <div
        className="relative flex items-center gap-3 overflow-hidden rounded-r-lg border-l-[3px] bg-raised/70 px-3 py-2"
        style={{ borderLeftColor: color, backgroundImage: `linear-gradient(90deg, ${color}26, transparent 75%)` }}
      >
        <SevenTvWatermark />
        <EmoteStack emotes={[change.emote]} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[0.8em] font-semibold tracking-wide uppercase" style={{ color }}>
            {t(label)}
            {showTimestamp && (
              <span data-clock className="font-mono font-normal tracking-normal text-fog normal-case tabular">
                {clock(message.createdAt)}
              </span>
            )}
          </p>
          <p className="text-[1em] leading-snug break-words text-mist">
            {change.oldName && (
              <>
                <span className="text-fog line-through">{change.oldName}</span> →{" "}
              </>
            )}
            <span className="font-semibold text-paper">{change.name}</span>
            {change.actor && (
              <span className="text-fog">
                {" "}
                {t("· by")} {change.actor}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
});
