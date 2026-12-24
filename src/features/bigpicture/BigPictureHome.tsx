import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { channelHref, keyOf } from "@/lib/channelKey";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Play, Volume2, VolumeX } from "lucide-react";
import { LivePill, Uptime } from "@/components/LiveSignal";
import { StreamCardSkeleton, StreamCardView } from "@/features/channel/StreamCardView";
import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import type { StreamCard } from "@/kick/types";
import { getCategories } from "@/kick/unofficial/categories";
import { getFeaturedLivestreams } from "@/kick/unofficial/featured";
import { useSession } from "@/features/auth/session";
import { CategoryCard, CategoryCardSkeleton } from "@/features/categories/CategoryCard";
import { useLibrary } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { LivePreview } from "@/features/home/LivePreview";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { Shelf } from "./BigPictureParts";
import { useTilePreviewPlaying } from "./HoverPreview";
import { usePartnerStreams } from "@/features/partners/usePartnerStreams";
import { t, tn } from "@/i18n";

const SHELF = 5;
/** How many streams take turns in the spotlight, and for how long each stays. */
const SPOTLIGHT_COUNT = 6;
const SPOTLIGHT_MS = 10_000;
/** Let the thumbnail settle before starting video, so quick changes do not spin up streams. */
const PREVIEW_DELAY_MS = 1_200;

function greeting(hour: number): string {
  if (hour < 5) return t("Up late");
  if (hour < 12) return t("Good morning");
  if (hour < 18) return t("Good afternoon");
  return t("Good evening");
}

/** Home in Big Picture: one stream large at the top, then shelves of tiles a few arrow presses apart. */
export function BigPictureHome() {
  const user = useSession((s) => s.user);
  const language = useSettings((s) => s.featuredLanguage);
  const { snapshot } = useLiveFollows();
  const followed = [...snapshot.streams.values()].sort((a, b) => b.viewers - a.viewers);
  const featured = useQuery({
    queryKey: ["featured", language],
    queryFn: () => getFeaturedLivestreams(language),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const categories = useQuery({ queryKey: ["categories", "top"], queryFn: () => getCategories(1), staleTime: 2 * 60_000 });

  // The spotlight takes turns: the biggest channels you follow that are live first, then what Kick features.
  // Which channels, not in which order: viewer counts move every minute and would reshuffle the turns (and jump to another stream).
  const followedKey = followed
    .slice(0, 3)
    .map((s) => s.slug)
    .sort()
    .join();
  const spotlights = useMemo<StreamCard[]>(() => {
    const picked = new Map<string, StreamCard>();
    for (const s of [...followed.slice(0, 3), ...(featured.data ?? [])]) if (!picked.has(s.slug)) picked.set(s.slug, s);
    return [...picked.values()].slice(0, SPOTLIGHT_COUNT);
    // The poll hands back new objects each time; the order of channels is what decides.
  }, [followedKey, featured.data]);
  // The stream on show is remembered by its channel, so a list that changes around it does not swap it for another.
  const [chosen, setChosen] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const found = spotlights.findIndex((s) => s.slug === chosen);
  const current = found >= 0 ? found : 0;
  const setTurn = (index: number) => setChosen(spotlights[index]?.slug ?? null);
  useEffect(() => {
    if (held || spotlights.length < 2) return;
    const timer = setTimeout(() => setChosen(spotlights[(current + 1) % spotlights.length]?.slug ?? null), SPOTLIGHT_MS);
    return () => clearTimeout(timer);
    // The timer starts again only when the stream on show changes or it is held/let go, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotlights[current]?.slug, held, spotlights.length]);

  const shelfFollowed = followed.slice(0, SHELF);
  const partners = usePartnerStreams().streams ?? [];
  const shown = new Set(spotlights.map((s) => s.slug));
  const more = (featured.data ?? []).filter((s) => !shown.has(s.slug)).slice(0, SHELF * 2);

  return (
    <div className="h-full overflow-y-auto px-10 pb-10 [scrollbar-width:none]">
      <h1 className="sr-only">{t("Home")}</h1>
      <Spotlight
        streams={spotlights}
        current={current}
        held={held}
        onSelect={setTurn}
        onHold={setHeld}
        greeting={
          <>
            {greeting(new Date().getHours())}
            {user ? `, ${user.name}` : ""}
            <span className="text-paper/40"> · </span>
            {followed.length > 0
              ? tn(followed.length, "{count} of your channels is live", "{count} of your channels are live")
              : t("Live on Kick right now")}
          </>
        }
      />

      <div className="mt-6 flex flex-col gap-8">
        {partners.length > 0 && (
          <Shelf title={t("SideKick Partners")} count={partners.length}>
            {partners.slice(0, SHELF).map((s) => (
              <StreamCardView key={s.userId} stream={s} />
            ))}
          </Shelf>
        )}
        {shelfFollowed.length > 0 && (
          <Shelf title={t("Live from your follows")} count={followed.length}>
            {shelfFollowed.map((s) => (
              <StreamCardView key={s.userId} stream={s} />
            ))}
          </Shelf>
        )}
        <RecentShelf />
        <Shelf title={t("Top categories")} more={{ href: "/browse", label: t("Browse all") }} columns="grid-cols-6">
          {categories.data
            ? categories.data.categories.slice(0, 6).map((c) => <CategoryCard key={c.id} category={c} />)
            : Array.from({ length: 6 }, (_, i) => <CategoryCardSkeleton key={i} />)}
        </Shelf>
        <Shelf title={t("More live on Kick")}>
          {featured.data
            ? more.map((s) => <StreamCardView key={s.slug} stream={s} />)
            : Array.from({ length: SHELF }, (_, i) => <StreamCardSkeleton key={i} />)}
        </Shelf>
      </div>
    </div>
  );
}

/**
 * The spotlight, edge to edge and with no box around anything: the live stream fills the whole width and dissolves into the page on the
 * left and at the bottom, and the text sits right on it, as on a streaming service's front page. The streams cross-fade (each picture
 * drifts slowly while it is on), the text rises into place line by line, and the faces at the bottom right pick a stream, each with a bar
 * that fills while it is on. It holds still while the pointer is over it or a face has the focus.
 */
function Spotlight({
  streams,
  current,
  held,
  onSelect,
  onHold,
  greeting,
}: {
  streams: StreamCard[];
  current: number;
  held: boolean;
  onSelect(index: number): void;
  onHold(held: boolean): void;
  greeting: ReactNode;
}) {
  // Held still while the pointer is over it or a face has the focus; either one alone keeps it (leaving a face does not let go while the
  // pointer is still there, and the other way round).
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => onHold(hovered || focused), [hovered, focused, onHold]);
  const stream = streams[current];
  const miniPlaying = usePlayerDock((s) => s.slug !== null);
  const [previewReady, setPreviewReady] = useState(false);
  // The setting that says whether the previews that play by themselves have sound; the button on the picture flips it.
  const sound = useSettings((s) => s.bigPicturePreviewSound);
  const previewVolume = useSettings((s) => s.bigPicturePreviewVolume);
  // A tile playing its own stream takes the sound; and once the hero is scrolled mostly out of sight it plays nothing at all.
  const tilePlaying = useTilePreviewPlaying();
  const sectionRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry !== undefined && entry.intersectionRatio >= 0.4), {
      threshold: [0, 0.4, 1],
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [!!stream]);
  const slug = stream?.slug;
  useEffect(() => {
    setPreviewReady(false);
    const timer = setTimeout(() => setPreviewReady(true), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [slug]);

  if (!stream) return <div className="-mx-10 h-[clamp(28rem,64vh,48rem)] animate-pulse bg-raised/30" aria-hidden />;
  const rise = (delay: number) => ({ animationDelay: `${delay}ms` });
  const riseClass = "motion-safe:animate-[hero-rise_650ms_var(--ease-out-quick)_both]";
  return (
    <section
      ref={sectionRef}
      aria-label={t("Spotlight")}
      className="relative isolate -mx-10 h-[clamp(28rem,64vh,48rem)] overflow-hidden"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* The pictures: one per stream, cross-fading; the live one drifts slowly while it is on. */}
      {streams.map((card, i) => (
        <div
          key={card.slug}
          aria-hidden
          className={cn(
            "absolute inset-0 -z-20 transition-opacity duration-[1100ms] motion-reduce:transition-none",
            i === current ? "opacity-100" : "opacity-0",
          )}
        >
          {card.thumbnailUrl && (
            <img
              src={card.thumbnailUrl}
              alt=""
              draggable={false}
              className={cn(
                "size-full object-cover transition-transform ease-linear",
                i === current ? "scale-[1.08] duration-[14000ms]" : "scale-100 duration-0",
              )}
            />
          )}
          {/* A stream already playing (mini player) keeps the CPU; no second video then. */}
          {i === current && previewReady && !miniPlaying && inView && (
            <LivePreview slug={card.slug} minHeight={720} maxHeight={1080} volume={sound && !tilePlaying ? previewVolume : 0} />
          )}
        </div>
      ))}
      {/* The picture dissolves into the page: from the left, from the bottom and a little from the top. */}
      <div className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/70 via-35% to-transparent to-75%" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-gradient-to-t from-ink to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-1/5 bg-gradient-to-b from-ink/80 to-transparent" />

      {/* Anywhere on the picture opens the stream. */}
      <Link
        href={channelHref(keyOf(stream))}
        aria-label={t("Watch {username}", { username: stream.username })}
        tabIndex={-1}
        className="absolute inset-0 -z-[5]"
      />

      <p className="absolute top-7 left-10 text-lg font-semibold text-signal [text-shadow:0_2px_16px_rgb(0_0_0/0.7)]">{greeting}</p>

      <div key={stream.slug} className="absolute bottom-16 left-10 flex max-w-[52%] flex-col gap-4">
        <p className={cn("flex items-center gap-3 text-lg text-mist", riseClass)} style={rise(0)}>
          <LivePill />
          <span>
            <b className="font-semibold text-paper tabular">{formatViewers(stream.viewers)}</b> {t("watching")}
          </span>
          {stream.startedAt && (
            <>
              <span aria-hidden className="size-1 rounded-full bg-fog" />
              <Uptime startedAt={stream.startedAt} className="text-lg text-mist" />
            </>
          )}
          {stream.category && (
            <>
              <span aria-hidden className="size-1 rounded-full bg-fog" />
              <span className="font-semibold text-signal">{stream.category.name}</span>
            </>
          )}
        </p>
        <div className={cn("flex flex-col gap-3", riseClass)} style={rise(70)}>
          <Avatar src={stream.avatarUrl} name={stream.username} size={52} live />
          <h2 className="truncate font-display text-8xl leading-[0.92] font-bold tracking-[-0.045em] text-paper [text-shadow:0_4px_40px_rgb(0_0_0/0.5)]">
            {stream.username}
          </h2>
        </div>
        <p
          className={cn("line-clamp-2 max-w-3xl text-2xl leading-snug text-paper/85 [text-shadow:0_2px_20px_rgb(0_0_0/0.6)]", riseClass)}
          style={rise(150)}
        >
          {stream.title}
        </p>
        <div className={cn("mt-2 flex items-center gap-3", riseClass)} style={rise(220)}>
          <Link
            href={channelHref(keyOf(stream))}
            className={cn("inline-flex h-14 items-center gap-3 rounded-xl px-9 text-lg font-bold", KEY_BASE, KEY_PRIMARY)}
          >
            <Play className="size-5 fill-current" />
            {t("Watch")}
          </Link>
          <Link href="/browse" className={cn("inline-flex h-14 items-center rounded-xl px-8 text-lg font-semibold", KEY_BASE, KEY_NEUTRAL)}>
            {t("Browse")}
          </Link>
        </div>
      </div>

      <SoundPill sound={sound} volume={previewVolume} />

      {streams.length > 1 && (
        <div
          role="group"
          aria-label={t("Featured streams")}
          className="absolute right-10 bottom-8 flex items-end gap-4 p-1"
          // Choosing a face holds the spotlight still; the rest of the time it moves on by itself.
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
          }}
        >
          {streams.map((card, i) => (
            <div key={card.slug} className="flex flex-col items-center gap-2.5">
              <button
                type="button"
                aria-label={t("Show {username}", { username: card.username })}
                aria-pressed={i === current}
                title={card.username}
                data-bp-round
                onFocus={() => onSelect(i)}
                onClick={() => onSelect(i)}
                className={cn(
                  "rounded-full transition-[opacity,transform] duration-300",
                  i === current ? "scale-110 opacity-100" : "opacity-55 hover:opacity-90",
                )}
              >
                <Avatar src={card.avatarUrl} name={card.username} size={56} live={i === current} className="bp-face" />
              </button>
            </div>
          ))}
        </div>
      )}
      {streams.length > 1 && (
        <>
          {/* How long until the next stream: a line along the bottom, full while it is held still. */}
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/[0.08]">
            <span
              key={stream.slug + String(held)}
              className={cn(
                "absolute inset-y-0 left-0 w-full origin-left bg-signal shadow-[0_0_12px_var(--color-signal)]",
                held ? undefined : "motion-safe:animate-[hero-progress_linear_forwards]",
              )}
              style={held ? undefined : { animationDuration: `${SPOTLIGHT_MS}ms` }}
            />
          </span>
        </>
      )}
    </section>
  );
}

/** Channels watched lately, as round faces: the quickest way back into a stream. */
function RecentShelf() {
  const recents = useLibrary((s) => s.recents).slice(0, 8);
  const { snapshot } = useLiveFollows();
  if (recents.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t("Jump back in")}</h2>
      <div className="-m-3 flex flex-wrap gap-x-6 gap-y-4 p-3">
        {recents.map((r) => (
          <Link
            key={keyOf(r)}
            href={channelHref(keyOf(r))}
            data-bp-round
            className="flex w-24 flex-col items-center gap-2 rounded-xl text-center text-sm text-mist hover:text-paper"
          >
            <Avatar src={r.avatarUrl} name={r.name} size={72} live={snapshot.streams.has(keyOf(r))} className="bp-face" />
            <span className="w-full truncate">{r.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/**
 * The sound of the spotlight's preview, in the top right corner: a pill with a small equaliser while it plays and the level. Resting on
 * it (pointer or focus) unfolds a slider for the level; a click on the speaker turns the sound on and off.
 */
function SoundPill({ sound, volume }: { sound: boolean; volume: number }) {
  const pct = Math.round(volume * 100);
  return (
    <div className="group/sound absolute top-6 right-10 flex h-12 items-center gap-3 rounded-2xl bg-black/45 pr-5 pl-2 ring-1 ring-white/[0.12] backdrop-blur-xl">
      <button
        type="button"
        onClick={() => updateSettings({ bigPicturePreviewSound: !sound })}
        aria-pressed={sound}
        aria-label={sound ? t("Turn the preview sound off") : t("Turn the preview sound on")}
        title={sound ? t("Preview sound: on") : t("Preview sound: off")}
        className={cn("flex h-9 items-center gap-2.5 rounded-xl px-2", sound ? "text-paper" : "text-mist")}
      >
        {sound ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
        <span aria-hidden className="flex h-4 items-end gap-[2px]">
          {[0, 0.2, 0.45, 0.1].map((delay) => (
            <span
              key={delay}
              style={{ animationDelay: `${delay}s` }}
              className={cn(
                "h-full w-[3px] origin-bottom rounded-full",
                sound ? "bg-signal motion-safe:animate-[bp-wave_0.9s_ease-in-out_infinite]" : "scale-y-25 bg-fog",
              )}
            />
          ))}
        </span>
      </button>
      <span className="grid w-0 overflow-hidden transition-[width] duration-300 ease-[var(--ease-out-quick)] group-focus-within/sound:w-32 group-hover/sound:w-32">
        <input
          type="range"
          min={0}
          max={100}
          value={pct}
          onChange={(e) => updateSettings({ bigPicturePreviewVolume: Number(e.target.value) / 100, bigPicturePreviewSound: true })}
          aria-label={t("Preview volume")}
          className="w-28 accent-[var(--color-signal)]"
        />
      </span>
      <span className="w-10 text-right text-sm font-semibold text-paper tabular">{sound ? `${pct}%` : t("Off")}</span>
    </div>
  );
}
