import blerpLogo from "@/assets/blerp.png";
import { call } from "@/lib/ipc";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import type { BlockOf } from "../schema";
import { Sheet, type BlockContext } from "./parts";

function Wave({ bars, className }: { bars: number; className?: string }) {
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center gap-[3px]", className)}>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          data-decor-anim
          style={{
            height: `${Math.round(18 + 82 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45)))}%`,
            animationDelay: `-${((i * 0.13) % 0.9).toFixed(2)}s`,
          }}
          className="w-[3px] rounded-full bg-[#ff2f5f] motion-safe:animate-[eq-bar_1.1s_ease-in-out_infinite]"
        />
      ))}
    </span>
  );
}

export function BlerpBlock({ block, ctx }: { block: BlockOf<"blerp">; ctx: BlockContext }) {
  const card = block.look === "card";
  const text = block.text || t("Send a sound to the stream");
  const look = cn(
    "flex h-full w-full [text-align:var(--tx,left)]",
    card
      ? "relative flex-col [align-items:var(--ax,flex-start)] [justify-content:var(--ay,flex-start)] gap-1.5 px-4.5 py-4"
      : "[align-items:var(--ay,center)] [justify-content:var(--ax,flex-start)] gap-3 px-3.5 py-2.5",
  );
  const content = (
    <>
      <img src={blerpLogo} alt="Blerp" draggable={false} className={cn("w-auto shrink-0", card ? "h-[34px]" : "h-6")} />
      <span className={cn("min-w-0", card ? "font-medium" : "flex-[var(--fill,1)] text-xs leading-tight text-mist")}>{text}</span>
      <Wave
        bars={card ? 44 : 5}
        className={card ? "[margin-top:var(--push,auto)] h-8 w-full justify-between opacity-55" : "h-[22px] @max-[220px]:hidden"}
      />
    </>
  );
  return (
    <Sheet
      tint={card ? "rgb(255 47 95 / 0.14)" : undefined}
      className={cn("p-0", card && "bg-[color-mix(in_srgb,#ff2f5f_14%,var(--color-graphite))]")}
    >
      {ctx.interactive ? (
        <button
          type="button"
          title={t("Blerp sounds")}
          onClick={() => void call("blerp_open", { slug: ctx.slug, name: ctx.blerpName }).catch(() => undefined)}
          className={look}
        >
          {content}
        </button>
      ) : (
        <div className={look}>{content}</div>
      )}
    </Sheet>
  );
}
