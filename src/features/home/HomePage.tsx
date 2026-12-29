import { lazy, Suspense, type ReactNode } from "react";
import { channelHref, keyOf } from "@/lib/channelKey";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Panel } from "@/components/Panel";
import { SeeAll } from "@/components/SeeAll";
import { SectionLabel } from "@/components/Notice";
import { StreamCardSkeleton, StreamCardView } from "@/features/channel/StreamCardView";
import { cn } from "@/lib/cn";
import { useSideTheme } from "@/app/side/sideTheme";
import { formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { FEATURED_LANGUAGES, getFeaturedLivestreams } from "@/kick/unofficial/featured";
import { useLibrary, useAllFollows } from "@/features/library/library";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { getCategories, type Category } from "@/kick/unofficial/categories";
import { getLiveTotals, getRecommendedCategories, getRecommendedLivestreams } from "@/kick/unofficial/recommendations";
import { useKickSession } from "@/features/auth/kickSession";
import { CategoryCard, CategoryCardSkeleton } from "@/features/categories/CategoryCard";
import { useSession } from "@/features/auth/session";
import { useUi } from "@/app/ui";
import { DotHeading } from "./DotHeading";
import { Hero } from "./Hero";

const BigPictureHome = lazy(() => import("@/features/bigpicture/BigPictureHome").then((m) => ({ default: m.BigPictureHome })));
import { ThemeBanner } from "./ThemeBanner";
import { TsushimaFold } from "./TsushimaFold";
import { HomeSunset } from "@/app/ThemeSky";
import { HomeStorm } from "@/app/DoomsdayStorm";
import { inkScene, useTsushimaArt } from "@/app/TsushimaScene";
import { shadeMetro, useMetroArt } from "@/app/MetroScene";
import { MetroFold } from "./MetroFold";
import { useEvents } from "@/features/events/useEvents";
import { EventCard, EventCardSkeleton } from "@/features/events/EventCard";
import { useNow } from "@/components/useNow";
import { t } from "@/i18n";
import { LivePartners } from "@/features/partners/PartnerCarousel";
import { usePartnerStore } from "@/features/partners/partners";

const FEATURED_REFRESH_MS = 2 * 60_000;
const SKELETON_CARDS = 8;

export function HomePage() {
  const bigPicture = useUi((s) => s.bigPicture);
  const tsushima = useTsushimaArt();
  const metro = useMetroArt();
  const side = useSideTheme();
  if (bigPicture)
    return (
      <Suspense fallback={null}>
        <BigPictureHome />
      </Suspense>
    );
  if (tsushima) return <TsushimaHome />;
  if (metro) return <MetroHome />;
  if (side) return <SideHome />;
  return (
    <Panel>
      {/* Isolated so the theme's sunset sits over the panel's own colour but under the page. */}
      <div className="relative isolate min-h-full">
        <HomeSunset />
        <HomeStorm />
        <div className="mx-auto flex max-w-[1800px] flex-col gap-10 px-8 py-8">
          <Greeting />
          <ThemeBanner />
          <Hero />
          <Columns>
            <FollowedLive />
            <LivePartners />
            <Recommended />
            <LiveEvents />
            <TopCategories />
            <Featured />
          </Columns>
        </div>
      </div>
    </Panel>
  );
}

/** The streams on the left, the person's own channels beside them: wide windows are used, narrow ones stack. */
function Columns({ children }: { children: ReactNode }) {
  const side = useSideTheme();
  // The SIDEKICK theme has the person's channels in its own panel already.
  if (side)
    return (
      <div className="flex min-w-0 flex-col gap-10">
        {children}
        <RecentlyWatched />
      </div>
    );
  return (
    <div className="grid gap-x-8 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-10">{children}</div>
      <aside className="flex min-w-0 flex-col gap-10">
        <YourChannels />
        <RecentlyWatched />
      </aside>
    </div>
  );
}

/**
 * Home in the Ghost of Tsushima theme: no panel, the window's key art open at the top (TsushimaFold) and ink running over it
 * as the streams come up. The page reaches the window's edges and starts under the sidebar's brush stroke (TsushimaScene).
 */
function TsushimaHome() {
  return (
    <Panel onScroll={inkScene} className="-mr-3 -ml-4 h-[calc(100%+12px)] rounded-none bg-transparent shadow-none ring-0">
      <TsushimaFold />
      <div
        data-tsushima-home
        className="flex flex-col gap-10 bg-[linear-gradient(transparent,rgb(9_9_10/0.8)_70px,rgb(9_9_10/0.95)_190px,var(--color-ink)_320px)] pt-13 pr-8 pb-12 pl-[58px]"
      >
        <div className="flex flex-col gap-4">
          <Greeting seeAll />
          <FollowedLive bare />
        </div>
        <Columns>
          <LivePartners />
          <Recommended />
          <LiveEvents />
          <TopCategories />
          <Featured />
        </Columns>
      </div>
    </Panel>
  );
}

/** Home in the Metro 2039 theme: like Ghost of Tsushima's, no panel, the window's key art open at the top (MetroFold), logo and all. */
function MetroHome() {
  return (
    <Panel onScroll={shadeMetro} className="-mr-3 -ml-4 h-[calc(100%+12px)] rounded-none bg-transparent shadow-none ring-0">
      <MetroFold />
      <div
        data-metro-home
        className="flex flex-col gap-10 bg-[linear-gradient(transparent,rgb(10_11_13/0.8)_70px,rgb(10_11_13/0.95)_190px,var(--color-ink)_320px)] pt-13 pr-8 pb-12 pl-[58px]"
      >
        <div className="flex flex-col gap-4">
          <Greeting seeAll />
          <FollowedLive bare />
        </div>
        <Columns>
          <LivePartners />
          <Recommended />
          <LiveEvents />
          <TopCategories />
          <Featured />
        </Columns>
      </div>
    </Panel>
  );
}

/** Home in the SIDEKICK theme: no panel, the page lies on the window itself, over a tail that chases the pointer. */
function SideHome() {
  return (
    <div className="relative isolate -mr-3 h-[calc(100%+12px)]">
      <Panel className="rounded-none bg-transparent shadow-none ring-0">
        <div className="mx-auto flex max-w-[1800px] flex-col gap-10 px-8 pt-10 pb-12">
          <Greeting />
          <Hero />
          <Columns>
            <FollowedLive />
            <LivePartners />
            <Recommended />
            <LiveEvents />
            <TopCategories />
            <Featured />
          </Columns>
        </div>
      </Panel>
    </div>
  );
}

function CardGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-5 gap-y-7">{children}</div>;
}

function greeting(hour: number): string {
  if (hour < 5) return t("Up late");
  if (hour < 12) return t("Good morning");
  if (hour < 18) return t("Good afternoon");
  return t("Good evening");
}

/** "Good evening, NightOwl" and how many follows are live: a friendly first line. `seeAll`: with the way to all of them, for a page whose row of them has no header. */
function Greeting({ seeAll = false }: { seeAll?: boolean }) {
  const user = useSession((s) => s.user);
  const { snapshot } = useLiveFollows();
  const live = snapshot.streams.size;
  const side = useSideTheme();
  const hello = greeting(new Date().getHours());
  const totals = useQuery({
    queryKey: ["live-totals"],
    queryFn: getLiveTotals,
    staleTime: 60_000,
    refetchInterval: FEATURED_REFRESH_MS,
  }).data;
  return (
    <header className="flex flex-wrap items-end justify-between gap-2">
      {/* With the link it is a row's header, so all on one line. */}
      <div className={cn(side && "min-w-0 flex-1", seeAll && "flex flex-wrap items-baseline gap-x-3.5")}>
        {side ? (
          <DotHeading id="home" lines={[user ? [`${hello}, `, { colored: user.name }] : [hello]]} max="3.75rem" />
        ) : (
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">
            {hello}
            {user ? `, ${user.name}` : ""}
          </h1>
        )}
        <p className={cn("text-fog", side ? "mt-1 text-[0.9375rem]" : "mt-0.5 text-[0.8125rem]")}>
          {live > 0 ? (
            <>
              <span className="font-semibold text-signal">{live}</span>{" "}
              {live === 1 ? t("channel you follow is") : t("channels you follow are")} {t("live right now")}
            </>
          ) : (
            t("Here's what's live on Kick right now")
          )}
          {totals && (
            <span className="tabular">
              {" · "}
              {t("{streamers} streamers, {viewers} viewers", {
                streamers: formatViewers(totals.streamers),
                viewers: formatViewers(totals.viewers),
              })}
            </span>
          )}
        </p>
      </div>
      {seeAll && live > 0 && <SeeAll href="/following">{t("See all")}</SeeAll>}
    </header>
  );
}

function SectionHeader({ title, count, href, cta = t("See all") }: { title: string; count?: number; href?: string; cta?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <SectionLabel count={count}>{t(title)}</SectionLabel>
      {href && <SeeAll href={href}>{cta}</SeeAll>}
    </div>
  );
}

const FOLLOWED_SHOWN = 8;

/** Followed channels that are live (the top ones). Hidden when none are. `bare`: without its header. */
function FollowedLive({ bare = false }: { bare?: boolean }) {
  const { snapshot } = useLiveFollows();
  const partners = usePartnerStore((s) => s.bySlug);
  // SideKick Partners first, then the most watched.
  const rank = (slug: string) => (partners.has(slug.toLowerCase()) ? 0 : 1);
  const live = [...snapshot.streams.values()].sort((a, b) => rank(a.slug) - rank(b.slug) || b.viewers - a.viewers);
  if (live.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      {!bare && (
        <SectionHeader
          title={t("Live from your follows")}
          count={live.length}
          href={live.length > FOLLOWED_SHOWN ? "/following" : undefined}
        />
      )}
      <CardGrid>
        {live.slice(0, FOLLOWED_SHOWN).map((stream) => (
          <StreamCardView key={stream.userId} stream={stream} />
        ))}
      </CardGrid>
    </section>
  );
}

const RECOMMENDED_SHOWN = 8;

/**
 * What Kick recommends to the signed-in user in Home's language. Nothing without a kick.com session (or on Kick's error): "More live
 * on Kick" covers it. `undefined` while the list loads.
 */
function useRecommended() {
  const language = useSettings((s) => s.featuredLanguage);
  const signedIn = useKickSession((s) => s.status === "connected");
  const { snapshot } = useLiveFollows();
  const partners = usePartnerStore((s) => s.bySlug);
  const query = useQuery({
    queryKey: ["recommended-streams", language],
    queryFn: () => getRecommendedLivestreams(language),
    enabled: signedIn,
    staleTime: 60_000,
    refetchInterval: FEATURED_REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  if (!signedIn || query.error) return [];
  // The rows above already show the live channels you follow and the partners: not twice.
  return query.data
    ?.filter((s) => !snapshot.streams.has(keyOf({ slug: s.slug })) && !partners.has(s.slug.toLowerCase()))
    .slice(0, RECOMMENDED_SHOWN);
}

function Recommended() {
  const streams = useRecommended();
  if (streams?.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <SectionLabel>{t("Recommended for you")}</SectionLabel>
      <CardGrid>
        {streams
          ? streams.map((stream) => <StreamCardView key={stream.slug} stream={stream} />)
          : Array.from({ length: RECOMMENDED_SHOWN }, (_, i) => <StreamCardSkeleton key={i} />)}
      </CardGrid>
    </section>
  );
}

function Featured() {
  const language = useSettings((s) => s.featuredLanguage);
  const featured = useQuery({
    queryKey: ["featured", language],
    queryFn: () => getFeaturedLivestreams(language),
    staleTime: 60_000,
    refetchInterval: FEATURED_REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  // Not twice on one page: the partners and the streams the Recommended row already shows are left out here.
  const partners = usePartnerStore((s) => s.bySlug);
  const shown = new Set(useRecommended()?.map((s) => s.slug));
  const streams = featured.data?.filter((s) => !shown.has(s.slug) && !partners.has(s.slug.toLowerCase()));

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionLabel>{t("More live on Kick")}</SectionLabel>
        <LanguagePicker value={language} onChange={(code) => updateSettings({ featuredLanguage: code })} />
      </div>
      {featured.error && !featured.data ? (
        <div className="flex items-center gap-3 text-[0.8125rem] text-fog">
          {describeError(featured.error)}
          <Button size="sm" onClick={() => void featured.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : (
        <div className={cn("transition-opacity duration-150", featured.isPlaceholderData && "opacity-60")}>
          <CardGrid>
            {streams
              ? streams.map((stream) => <StreamCardView key={stream.slug} stream={stream} />)
              : Array.from({ length: SKELETON_CARDS }, (_, i) => <StreamCardSkeleton key={i} />)}
          </CardGrid>
          {streams?.length === 0 && <p className="text-[0.8125rem] text-fog">{t("No featured streams in this language right now.")}</p>}
        </div>
      )}
    </section>
  );
}

function LanguagePicker({ value, onChange }: { value: string; onChange(code: string): void }) {
  return (
    <div
      role="radiogroup"
      aria-label={t("Featured language")}
      className="flex flex-wrap gap-1 rounded-xl bg-ink/60 p-1 ring-1 ring-white/[0.04]"
    >
      {FEATURED_LANGUAGES.map((language) => {
        const selected = language.code === value;
        return (
          <button
            key={language.code}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(language.code)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150",
              selected ? "bg-signal text-signal-ink" : "text-fog hover:bg-hover hover:text-paper",
            )}
          >
            {t(language.label)}
          </button>
        );
      })}
    </div>
  );
}

/** Kick events on now (kick.com/events) as a single row of posters, leading to the Events page. Hidden when none are on. */
function LiveEvents() {
  const events = useEvents("live");
  if (events.error || events.data?.length === 0) return null;
  const needsClock = events.data?.some((e) => e.phase === "pre") ?? false;
  return <LiveEventsSection events={events.data} needsClock={needsClock} />;
}

function LiveEventsSection({ events, needsClock }: { events: ReturnType<typeof useEvents>["data"]; needsClock: boolean }) {
  return (
    <section className="flex flex-col gap-4">
      <SectionHeader title={t("Events")} count={events?.length} href="/events" />
      {/* One row, as many posters as fit; the rest wait on the Events page. The padding keeps the hover lift unclipped. */}
      <div className="-mx-2 -mt-2 grid auto-rows-[0] grid-cols-[repeat(auto-fill,minmax(160px,1fr))] grid-rows-[auto] gap-x-4 overflow-hidden px-2 pt-2">
        {events ? (
          needsClock ? (
            <TickingEventCards events={events} />
          ) : (
            events.map((event) => <EventCard key={event.id} event={event} now={0} />)
          )
        ) : (
          Array.from({ length: 6 }, (_, i) => <EventCardSkeleton key={i} />)
        )}
      </div>
    </section>
  );
}

function TickingEventCards({ events }: { events: NonNullable<ReturnType<typeof useEvents>["data"]> }) {
  const now = useNow();
  return (
    <>
      {events.map((event) => (
        <EventCard key={event.id} event={event} now={now} />
      ))}
    </>
  );
}

const TOP_CATEGORIES = 8;

/** The most watched categories right now, leading to Browse. */
function TopCategories() {
  const query = useQuery({ queryKey: ["categories", "top"], queryFn: () => getCategories(1), staleTime: 2 * 60_000 });
  const language = useSettings((s) => s.featuredLanguage);
  const signedIn = useKickSession((s) => s.status === "connected");
  const forYou = useQuery({
    queryKey: ["recommended-categories", language],
    queryFn: () => getRecommendedCategories(language),
    enabled: signedIn,
    staleTime: 10 * 60_000,
  });
  // Signed in: Kick's picks, with the viewer counts the top list knows (Kick sends none with them). Otherwise, or on an error: the top list.
  const viewers = new Map(query.data?.categories.map((c) => [c.id, c.viewers]));
  const personal = signedIn && !forYou.error && forYou.data?.length !== 0;
  const categories: Category[] | undefined = personal
    ? forYou.data?.map((c) => ({ ...c, viewers: viewers.get(c.id) ?? 0 }))
    : query.data?.categories;
  if (query.error && !personal) return null;
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <SectionLabel>{personal ? t("Categories for you") : t("Top categories")}</SectionLabel>
        <SeeAll href="/browse">{t("Browse all")}</SeeAll>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-6">
        {categories
          ? categories.slice(0, TOP_CATEGORIES).map((c) => <CategoryCard key={c.id} category={c} />)
          : Array.from({ length: TOP_CATEGORIES }, (_, i) => <CategoryCardSkeleton key={i} />)}
      </div>
    </section>
  );
}

const CHANNELS_SHOWN = 12;

/** The channels you follow: the live ones first, with their viewers, then the offline ones dimmed. */
function YourChannels() {
  const follows = useAllFollows();
  const { snapshot } = useLiveFollows();
  if (follows.length === 0) return null;
  const live = follows
    .filter((f) => snapshot.streams.has(keyOf(f)))
    .sort((a, b) => (snapshot.streams.get(keyOf(b))?.viewers ?? 0) - (snapshot.streams.get(keyOf(a))?.viewers ?? 0));
  const offline = follows.filter((f) => !snapshot.streams.has(keyOf(f)));
  const shown = [...live, ...offline].slice(0, CHANNELS_SHOWN);
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title={t("Your channels")} count={live.length} href={follows.length > CHANNELS_SHOWN ? "/following" : undefined} />
      <ul className="flex flex-col gap-0.5">
        {shown.map((f) => {
          const stream = snapshot.streams.get(keyOf(f));
          return (
            <li key={keyOf(f)}>
              <Link
                href={channelHref(keyOf(f))}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-hover",
                  stream ? "text-paper" : "text-fog hover:text-paper",
                )}
              >
                <Avatar
                  src={f.avatarUrl}
                  name={f.name}
                  size={30}
                  live={stream !== undefined}
                  className={cn(!stream && "opacity-50 grayscale")}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-semibold">{f.name}</span>
                  {stream && <span className="block truncate text-2xs text-fog">{stream.category?.name ?? stream.title}</span>}
                </span>
                {stream ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-2xs text-mist tabular">
                    <span className="size-1.5 rounded-full bg-signal" />
                    {formatViewers(stream.viewers)}
                  </span>
                ) : (
                  <span className="shrink-0 text-2xs">{t("Offline")}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecentlyWatched() {
  const recents = useLibrary((s) => s.recents);
  const { snapshot } = useLiveFollows();
  if (recents.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <SectionLabel>{t("Jump back in")}</SectionLabel>
      <div className="flex flex-wrap gap-2">
        {recents.map((r) => (
          <Link
            key={keyOf(r)}
            href={channelHref(keyOf(r))}
            className="inline-flex items-center gap-2.5 rounded-full bg-raised py-1 pr-3.5 pl-1 text-[0.8125rem] font-medium text-mist ring-1 ring-white/[0.04] transition-colors duration-150 hover:bg-hover hover:text-paper"
          >
            <Avatar src={r.avatarUrl} name={r.name} size={26} live={snapshot.streams.has(keyOf(r))} />
            {r.name}
          </Link>
        ))}
      </div>
    </section>
  );
}
