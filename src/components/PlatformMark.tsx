import { cn } from "@/lib/cn";
import type { Platform } from "@/lib/channelKey";
import { SocialIcon } from "./SocialIcon";

/** Kick's "K" mark, in Kick green (the theme's signal colour unless a class overrides the fill). */
export function KickMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20.5 24" aria-hidden className={cn("fill-signal", className)}>
      <path d="M0 .028h7.7v5.32h2.561v-2.66h2.562V.028h7.7v7.996H17.96v2.66h-2.562v2.66h2.562v2.66h2.562V24h-7.699v-2.66h-2.562v-2.66H7.7V24H0V.028Z" />
    </svg>
  );
}

/** A small platform glyph on the corner of a channel's avatar: Kick's green K or Twitch's glyph (undefined = Kick). Its parent is `relative`. */
export function PlatformMark({ platform, size = 14, className }: { platform: Platform | undefined; size?: number; className?: string }) {
  const twitch = platform === "twitch";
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
