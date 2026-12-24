import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { channelHref, keyOf } from "@/lib/channelKey";
import { createPortal } from "react-dom";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Search as SearchIcon, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LivePill } from "@/components/LiveSignal";
import { StreamCardSkeleton, StreamCardView } from "@/features/channel/StreamCardView";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { setPaletteOpen } from "@/app/ui";
import { describeError } from "@/kick/errors";
import { getCategories } from "@/kick/unofficial/categories";
import { getFeaturedLivestreams } from "@/kick/unofficial/featured";
import { searchKick, type SearchCategory, type SearchStream } from "@/kick/unofficial/search";
import { CategoryCard, CategoryCardSkeleton } from "@/features/categories/CategoryCard";
import { useSettings } from "@/features/settings/settings";
import { useLibrary, useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { useHoverPreview } from "./HoverPreview";
import { t } from "@/i18n";

const DEBOUNCE_MS = 250;
const MIN_CHARS = 2;

const close = () => setPaletteOpen(false);

const REVEAL_MS = 460;
const REVEAL_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/** The search pill in the bar, as an inset that clips the screen down to the pill's own shape. */
function pillInset(): string | null {
  const pill = document.querySelector<HTMLElement>("[data-bp-search-pill]");
  if (!pill || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const r = pill.getBoundingClientRect();
  if (r.width === 0) return null;
  return `inset(${r.top}px ${window.innerWidth - r.right}px ${window.innerHeight - r.bottom}px ${r.left}px round ${r.height / 2}px)`;
}

/**
 * Search in Big Picture: a big field and, as you type, everything Kick finds as tiles you reach with the arrow keys. Nothing is opened by
 * the typed text itself; Enter or Down moves into the results. Live streams play on the spot, like on the other pages.
 */
export function BigPictureSearch() {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const resultsRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Opening a stream or a category from the suggestions moves the page on; the search closes with it.
  const [location] = useLocation();
  const openedAt = useRef(location);
  useEffect(() => {
    if (location !== openedAt.current) close();
  }, [location]);

  // The screen unfolds out of the search pill in the bar, and folds back into it when it closes.
  useLayoutEffect(() => {
    const from = pillInset();
    if (from)
      rootRef.current?.animate([{ clipPath: from }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }], {
        duration: REVEAL_MS,
        easing: REVEAL_EASE,
      });
  }, []);
  // Esc closes it wherever the focus is, also after a click on an empty spot has taken the focus off everything in here.
  const foldRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      foldRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  const fold = () => {
    const to = pillInset();
    const el = rootRef.current;
    if (!to || !el) return close();
    const animation = el.animate([{ clipPath: "inset(0px 0px 0px 0px round 0px)" }, { clipPath: to }], {
      duration: REVEAL_MS * 0.7,
      easing: REVEAL_EASE,
      fill: "forwards",
    });
    animation.onfinish = close;
  };
  foldRef.current = fold;

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const searching = term.length >= MIN_CHARS;
  const search = useQuery({
    queryKey: ["kick-search", term.toLowerCase()],
    queryFn: () => searchKick(term),
    enabled: searching,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const results = searching ? search.data : undefined;
  const nothing = results && results.streams.length + results.channels.length + results.categories.length === 0;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal
      aria-label={t("Search")}
      className="fixed inset-0 z-50 flex flex-col bg-ink/95 backdrop-blur-2xl"
    >
      <div className="flex items-center gap-4 px-12 pt-10 pb-6">
        <label className="flex h-16 min-w-0 flex-1 items-center gap-4 rounded-2xl bg-raised px-7 ring-1 ring-white/[0.08] focus-within:ring-signal">
          <SearchIcon className="size-6 shrink-0 text-fog" />
          <input
            autoFocus
            data-bp-land
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                resultsRef.current?.querySelector<HTMLElement>("[data-search-result]")?.focus();
              }
            }}
            placeholder={t("Search channels, streams and categories")}
            aria-label={t("Search Kick")}
            className="min-w-0 flex-1 bg-transparent text-2xl text-paper outline-none placeholder:text-fog"
          />
        </label>
        <button
          type="button"
          onClick={fold}
          aria-label={t("Close search")}
          title={t("Close (Esc)")}
          className={cn("flex size-16 shrink-0 items-center justify-center rounded-xl text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL)}
        >
          <X className="size-6" />
        </button>
      </div>
      <div ref={resultsRef} className="flex min-h-0 flex-1 flex-col gap-10 overflow-y-auto px-12 pt-2 pb-20 [scrollbar-width:none]">
        {!searching && <Suggestions />}
        {searching && !results && !search.error && <p className="text-lg text-fog">{t("Searching Kick…")}</p>}
        {searching && search.error && (
          <p className="text-lg text-fog">
            {t("Kick search unavailable:")} {describeError(search.error)}
          </p>
        )}
        {nothing && (
          <p className="text-lg text-fog">
            {t("Nothing found for “")}
            {term}”.
          </p>
        )}
        {results && results.streams.length > 0 && (
          <Group title={t("Live now")}>
            <div className="grid grid-cols-4 gap-6">
              {results.streams.map((s) => (
                <StreamTile key={s.slug} stream={s} />
              ))}
            </div>
          </Group>
        )}
        {results && results.channels.length > 0 && (
          <Group title={t("Channels")}>
            <div className="flex flex-wrap gap-x-6 gap-y-4">
              {results.channels.map((c) => (
                <Face key={c.slug} slug={c.slug} name={c.username} avatarUrl={c.avatarUrl} live={c.live} verified={c.verified} />
              ))}
            </div>
          </Group>
        )}
        {results && results.categories.length > 0 && (
          <Group title={t("Categories")}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-6">
              {results.categories.map((c) => (
                <CategoryTile key={c.slug} category={c} />
              ))}
            </div>
          </Group>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="-m-3 flex flex-col gap-4 p-3">
      <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t(title)}</h2>
      {children}
    </section>
  );
}

/** Before anything is typed: your own channels, what is live on Kick and the biggest categories, so the screen is never empty. */
function Suggestions() {
  const follows = useAllFollows();
  const recents = useLibrary((s) => s.recents);
  const language = useSettings((s) => s.featuredLanguage);
  const { snapshot } = useLiveFollows();
  const featured = useQuery({
    queryKey: ["featured", language],
    queryFn: () => getFeaturedLivestreams(language),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const categories = useQuery({ queryKey: ["categories", "top"], queryFn: () => getCategories(1), staleTime: 2 * 60_000 });
  const people = [...follows, ...recents.filter((r) => !follows.some((f) => keyOf(f) === keyOf(r)))];
  // Live ones first.
  people.sort((a, b) => Number(snapshot.streams.has(keyOf(b))) - Number(snapshot.streams.has(keyOf(a))));
  return (
    <>
      {people.length > 0 && (
        <Group title={t("Your channels")}>
          <div className="flex flex-wrap gap-x-6 gap-y-4">
            {people.slice(0, 14).map((p) => (
              <Face key={keyOf(p)} slug={keyOf(p)} name={p.name} avatarUrl={p.avatarUrl} live={snapshot.streams.has(keyOf(p))} />
            ))}
          </div>
        </Group>
      )}
      <Group title={t("Live on Kick right now")}>
        <div className="grid grid-cols-4 gap-6">
          {featured.data
            ? featured.data.slice(0, 4).map((stream) => <StreamCardView key={stream.slug} stream={stream} />)
            : Array.from({ length: 4 }, (_, i) => <StreamCardSkeleton key={i} />)}
        </div>
      </Group>
      <Group title={t("Top categories")}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-6">
          {categories.data
            ? categories.data.categories.slice(0, 8).map((c) => <CategoryCard key={c.id} category={c} />)
            : Array.from({ length: 8 }, (_, i) => <CategoryCardSkeleton key={i} />)}
        </div>
      </Group>
    </>
  );
}

function Face({
  slug,
  name,
  avatarUrl,
  live,
  verified,
}: {
  slug: string;
  name: string;
  avatarUrl: string | null;
  live: boolean;
  verified?: boolean;
}) {
  return (
    <Link
      href={channelHref(slug)}
      onClick={close}
      data-search-result
      data-bp-round
      className="flex w-28 flex-col items-center gap-2 rounded-xl text-center text-sm text-mist hover:text-paper"
    >
      <Avatar src={avatarUrl} name={name} size={84} live={live} className="bp-face" />
      <span className="flex w-full items-center justify-center gap-1">
        <span className="truncate">{name}</span>
        {verified && <BadgeCheck className="size-4 shrink-0 text-signal" aria-label={t("Verified")} />}
      </span>
    </Link>
  );
}

function StreamTile({ stream }: { stream: SearchStream }) {
  const { bind, preview } = useHoverPreview(stream.slug);
  return (
    <Link
      href={channelHref(keyOf(stream))}
      onClick={close}
      data-search-result
      {...bind}
      className="group flex flex-col gap-3 rounded-xl bp-card outline-offset-4"
    >
      <div className="bp-thumb relative aspect-video overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05]">
        {stream.thumbnailUrl ? (
          <img src={stream.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
        ) : (
          <div className="size-full bg-gradient-to-br from-raised to-ink" />
        )}
        {preview}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5">
          <LivePill />
        </div>
      </div>
      <div className="min-w-0">
        <p className="truncate text-[0.8125rem] leading-snug font-semibold text-paper bp-title group-hover:text-signal">
          {stream.title || stream.slug}
        </p>
        <p className="truncate text-xs text-mist">{stream.slug}</p>
      </div>
    </Link>
  );
}

function CategoryTile({ category }: { category: SearchCategory }) {
  return (
    <Link
      href={`/category/${category.slug}`}
      onClick={close}
      data-search-result
      className="group flex flex-col gap-2 rounded-xl bp-card outline-offset-4"
    >
      <div className="bp-thumb aspect-[3/4] overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05]">
        {category.thumbnailUrl ? (
          <img src={category.thumbnailUrl} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center p-3 text-center text-[0.8125rem] font-semibold text-mist">
            {category.name}
          </div>
        )}
      </div>
      <p className="truncate text-[0.8125rem] font-semibold text-paper bp-title group-hover:text-signal">{category.name}</p>
    </Link>
  );
}
