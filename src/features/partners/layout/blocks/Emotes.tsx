import { useQuery } from "@tanstack/react-query";
import { channelQuery } from "@/features/channel/useChannel";
import { useKickEmotes, useSevenTvSets } from "@/features/emotes/useEmoteCatalog";
import { KICK_CHANNEL_SET_ID } from "@/kick/unofficial/kickEmotes";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Blank } from "./live";
import { Sheet, Title, type BlockContext } from "./parts";

/** A 7TV set can have a thousand; a block is a taste of them. */
const MOST = 60;

export function EmotesBlock({ block, ctx }: { block: BlockOf<"emotes">; ctx: BlockContext }) {
  // Not useChannel: it puts the channel among the watched ones, and the dashboard draws this block too.
  const userId = useQuery(channelQuery(ctx.slug)).data?.userId ?? null;
  const kick = useKickEmotes(ctx.slug, block.source !== "7tv");
  const { enabled, channel: seven } = useSevenTvSets(block.source === "kick" ? null : userId);
  const emotes = [
    ...(block.source === "7tv" ? [] : (kick.data?.find((set) => set.id === KICK_CHANNEL_SET_ID)?.emotes ?? [])),
    ...(block.source === "kick" || !enabled ? [] : (seven.data?.emotes ?? [])),
  ];
  const large = block.look === "large";
  return (
    <Sheet top>
      <Title
        block={block}
        fallback={t("Emotes")}
        aside={emotes.length > 0 && <span className="text-xs font-normal text-fog tabular">{emotes.length}</span>}
      />
      {emotes.length === 0 && <Blank loading={kick.isLoading || seven.isLoading}>{t("No emotes yet")}</Blank>}
      <ul className={cn("flex flex-wrap [justify-content:var(--ax,flex-start)]", large ? "gap-2" : "gap-1.5")}>
        {emotes.slice(0, MOST).map((emote) => (
          <li
            key={`${emote.source} ${emote.name}`}
            title={emote.name}
            className={cn("grid place-items-center bg-raised", large ? "size-13 rounded-xl p-2" : "size-9 rounded-[10px] p-1.5")}
          >
            <img
              src={large ? emote.previewUrl : emote.url}
              alt={emote.name}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="max-h-full max-w-full object-contain"
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
