import { Link } from "wouter";
import { LivePill } from "@/components/LiveSignal";
import { Skeleton } from "@/components/Skeleton";
import { formatViewers } from "@/lib/format";
import { useSettings } from "@/features/settings/settings";
import { useSpotlightStreams } from "./Hero";
import { t } from "@/i18n";

/**
 * The logo's place in the window, which the theme's announcement (TsushimaWelcome) keeps too: its left edge is that of Home's
 * content, clear of the sidebar (Rail.tsx: 240 or 64 px) and the ragged edge of its ink, and it ends before the samurai's head.
 */
export function useLogoPlace() {
  const left = useSettings((s) => (s.sidebarExpanded ? 240 : 64)) + 42;
  return { left, top: "calc(148 * var(--art))", width: `min(460 * var(--art), 654 * var(--art) - ${left}px)` };
}

/**
 * The Ghost of Tsushima theme's opening of Home: the window's key art left open, its logo in the bright sky and a
 * featured stream in the dark on the right, so the samurai between them stays clear. Sizes are in units of the art
 * (`--art`, index.css): whatever the window, the logo ends before his head.
 */
export function TsushimaFold() {
  const { top, width } = useLogoPlace();
  return (
    <section aria-label="Ghost of Tsushima" className="relative h-[min(480*var(--art),100vh-392px)] min-h-[330px]">
      <img
        src="/themes/tsushima/logo.webp"
        alt="Ghost of Tsushima"
        draggable={false}
        className="absolute left-[58px] min-w-[120px] motion-safe:animate-[fade-in_900ms_ease-out]"
        // The page starts below the title bar and under the sidebar's ink (HomePage.tsx).
        style={{ top: `calc(${top} - 56px)`, width }}
      />
      <FeaturedStream />
    </section>
  );
}

/** The most watched live partner, or Kick's top featured stream. A still picture, not a live preview as in Hero: the leaves are motion enough (Metro 2039: its embers). */
export function FeaturedStream() {
  const { streams, pending } = useSpotlightStreams();
  const stream = streams[0];
  const place = "absolute top-10 right-8 w-[clamp(240px,336*var(--art),440px)]";
  if (!stream) return pending ? <Skeleton className={`${place} aspect-video rounded-lg`} /> : null;
  return (
    <Link href={`/c/${stream.slug}`} className={`${place} group block rounded-lg outline-offset-4`}>
      <span className="relative block aspect-video overflow-hidden rounded-lg bg-raised shadow-[0_18px_50px_rgb(0_0_0/0.6)]">
        {stream.thumbnailUrl && (
          <img
            src={stream.thumbnailUrl}
            alt=""
            draggable={false}
            className="size-full object-cover transition-transform duration-300 ease-out-quick group-hover:scale-[1.04]"
          />
        )}
        <LivePill className="absolute top-2.5 left-2.5" />
        <span className="absolute right-2.5 bottom-2.5 rounded-[4px] bg-ink/80 px-1.5 py-0.5 text-2xs font-medium text-paper tabular">
          {formatViewers(stream.viewers)} {stream.viewers === 1 ? t("viewer") : t("viewers")}
        </span>
      </span>
      {/* Positioned, or the thumbnail's shadow would fall on the first line. */}
      <span className="relative mt-3 line-clamp-2 font-display text-lg leading-snug font-bold text-paper transition-colors duration-150 group-hover:text-signal">
        {stream.title || stream.username}
      </span>
      <span className="relative mt-1 block truncate text-[0.8125rem] text-mist [text-shadow:0_1px_10px_rgb(0_0_0/0.9)]">
        {[stream.username, stream.category?.name].filter(Boolean).join(", ")}
      </span>
    </Link>
  );
}
