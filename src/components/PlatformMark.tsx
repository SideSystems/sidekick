import { cn } from "@/lib/cn";
import type { Platform } from "@/lib/channelKey";
import { useSideTheme } from "@/app/side/sideTheme";
import { SocialIcon } from "./SocialIcon";

/** Kick's "K" mark, in Kick green (the theme's signal colour unless a class overrides the fill). */
export function KickMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20.5 24" aria-hidden className={cn("fill-signal", className)}>
      <path d="M0 .028h7.7v5.32h2.561v-2.66h2.562V.028h7.7v7.996H17.96v2.66h-2.562v2.66h2.562v2.66h2.562V24h-7.699v-2.66h-2.562v-2.66H7.7V24H0V.028Z" />
    </svg>
  );
}

/** One of the two triangles of SideKick's mark: the green one, pointing up, is Kick and the purple one, pointing down, is Twitch. */
export function PlatformTriangle({ twitch, className }: { twitch: boolean; className?: string }) {
  return (
    <svg
      viewBox={twitch ? "690 670 510 490" : "690 770 510 490"}
      role="img"
      aria-label={twitch ? "Twitch" : "Kick"}
      className={cn("shrink-0 overflow-visible", twitch ? "fill-[#a45cff]" : "fill-[#18f07f]", className)}
    >
      <path
        strokeLinejoin="round"
        d={
          twitch
            ? "M772.15 711.29A30 30 0 0 0 729.37 749.35L891.14 1108.25A30 30 0 0 0 933.92 1121.65L1152.13 990.72A30 30 0 0 0 1152.13 939.28Z"
            : "M891.14 821.75A30 30 0 0 1 933.92 808.35L1152.13 939.28A30 30 0 0 1 1152.13 990.72L772.15 1218.71A30 30 0 0 1 729.37 1180.65Z"
        }
      />
    </svg>
  );
}

/** A small platform glyph on the corner of a channel's avatar: Kick's green K or Twitch's glyph (undefined = Kick). Its parent is `relative`. */
export function PlatformMark({ platform, size = 14, className }: { platform: Platform | undefined; size?: number; className?: string }) {
  const twitch = platform === "twitch";
  const side = useSideTheme();
  if (side)
    return (
      <span
        title={twitch ? "Twitch" : "Kick"}
        className={cn("absolute -right-1 -bottom-0.5 flex", className)}
        style={{ width: size + 2, height: size + 2 }}
      >
        {/* Its edge is cut out of the picture under it. */}
        <PlatformTriangle twitch={twitch} className="size-full stroke-graphite stroke-[90] [paint-order:stroke]" />
      </span>
    );
  return (
    <span
      aria-label={twitch ? "Twitch" : "Kick"}
      title={twitch ? "Twitch" : "Kick"}
      className={cn(
        "absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full ring-2 ring-ink",
        twitch ? "bg-[#9146FF] text-white" : "bg-black",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {twitch ? <SocialIcon platform="twitch" className="size-[65%]" /> : <KickMark className="h-[55%] w-auto fill-[#53FC18]" />}
    </span>
  );
}
