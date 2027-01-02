import { Gamepad2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { channelQuery } from "@/features/channel/useChannel";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Blank, Shot } from "./live";
import { Sheet, Watermark, type BlockContext } from "./parts";

const MOST_PAST = 3;

/** The category of the stream, or of the last one; the cover and the earlier ones come from the channel's recent categories. */
export function GameBlock({ block, ctx }: { block: BlockOf<"game">; ctx: BlockContext }) {
  const web = useWebChannel(ctx.slug);
  // Not useChannel: it puts the channel among the watched ones, and the dashboard draws this block too.
  const now = useQuery(channelQuery(ctx.slug)).data?.category?.name;
  const recent = web.data?.about.recentCategories ?? [];
  const name = (ctx.live ? now : undefined) ?? recent[0]?.name ?? now;
  const cover = recent.find((c) => c.name === name)?.imageUrl ?? null;
  const past = block.past ? recent.filter((c) => c.name !== name).slice(0, MOST_PAST) : [];
  if (!name)
    return (
      <Sheet>
        <Blank loading={web.isLoading}>{t("No game yet")}</Blank>
      </Sheet>
    );
  const banner = block.look === "banner";
  const words = (
    <span className={cn("relative min-w-0", !banner && "flex-[var(--fill,1)]")}>
      <span className={cn("block text-xs", banner ? "text-white/75" : "text-fog")}>
        {ctx.live ? block.title || t("Playing now") : t("Last on stream")}
      </span>
      <span className={cn("line-clamp-2 leading-tight font-bold tracking-[-0.02em]", banner ? "text-[1.375rem]" : "text-lg")}>{name}</span>
      {past.length > 0 && (
        <span className="mt-2 flex flex-wrap [justify-content:var(--ax,flex-start)] gap-1.5">
          {past.map((c) => (
            <span
              key={c.slug}
              className={cn("max-w-full truncate rounded-full px-2.5 py-0.5 text-2xs", banner ? "bg-white/20" : "bg-raised text-mist")}
            >
              {c.name}
            </span>
          ))}
        </span>
      )}
    </span>
  );
  if (!banner)
    return (
      <Sheet row className="flex-row items-center justify-start gap-3.5 px-3">
        {cover ? (
          <Shot srcs={[cover]} className="aspect-[3/4] h-[92px]" />
        ) : (
          <span className="grid h-[92px] w-[69px] shrink-0 place-items-center rounded-xl bg-signal-soft text-signal">
            <Gamepad2 aria-hidden className="size-6" />
          </span>
        )}
        {words}
      </Sheet>
    );
  return (
    <Sheet className="bg-[#33245c] px-4.5 text-white">
      {cover && <img src={cover} alt="" draggable={false} className="absolute inset-0 size-full scale-125 object-cover blur-xl" />}
      <span aria-hidden className="absolute inset-0 bg-black/55" />
      <Watermark className="-right-3 -bottom-9 size-40 text-white">
        <Gamepad2 />
      </Watermark>
      {words}
    </Sheet>
  );
}
