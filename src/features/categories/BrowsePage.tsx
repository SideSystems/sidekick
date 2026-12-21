import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { LayoutGrid, Radio } from "lucide-react";
import { Button } from "@/components/Button";
import { useUi } from "@/app/ui";
import { BigPictureBrowse } from "@/features/bigpicture/BigPictureBrowse";
import { Panel } from "@/components/Panel";
import { Figure, FilterField, PageHeader, SectionTitle, Segmented } from "@/components/PageKit";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { getCategories, type Category } from "@/kick/unofficial/categories";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import type { Platform } from "@/lib/channelKey";
import { getTwitchGames, getTwitchGamesPage } from "@/platforms/twitch/directory";
import { useTwitchSession } from "@/platforms/twitch/session";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { CategoryCard, CategoryCardSkeleton } from "./CategoryCard";
import { LanguageChips, LiveStreamList, LoadMore } from "./browseParts";
import { getLanguage, t } from "@/i18n";

type Tab = "categories" | "live";

/** Remembered while the app runs, like kick.com's Browse tabs. */
let lastTab: Tab = "categories";
let lastPlatform: Platform = "kick";

/** How many of the most common tags are offered as chips, after the groups. */
const TAG_CHIPS = 6;
const TOP_COUNT = 3;

/** Browse, like kick.com: every category by viewers, or every live channel. */
export function BrowsePage() {
  const bigPicture = useUi((s) => s.bigPicture);
  return bigPicture ? <BigPictureBrowse /> : <RegularBrowsePage />;
}

function RegularBrowsePage() {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [platform, setPlatform] = useState<Platform>(lastPlatform);
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<string | null>(null);
  const language = useSettings((s) => s.browseLanguage);
  const setLanguage = (code: string | null) => updateSettings({ browseLanguage: code });
  const select = (next: Tab) => {
    lastTab = next;
    setTab(next);
  };
  const choosePlatform = (next: Platform) => {
    lastPlatform = next;
    setPlatform(next);
    setChip(null);
  };

  const categories = useInfiniteQuery({
    queryKey: ["categories"],
    queryFn: ({ pageParam }) => getCategories(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length + 1 : undefined),
    staleTime: 2 * 60_000,
    enabled: platform === "kick",
  });
  // Signed in to Twitch, Helix pages through all of its categories; signed out, its anonymous API gives the top 100.
  const twitchSignedIn = useTwitchSession((s) => s.phase === "signed-in");
  const twitchCategories = useQuery({
    queryKey: ["twitch-categories", getLanguage()],
    queryFn: getTwitchGames,
    staleTime: 2 * 60_000,
    enabled: platform === "twitch" && !twitchSignedIn,
  });
  const twitchPaged = useInfiniteQuery({
    queryKey: ["twitch-categories-paged", getLanguage()],
    queryFn: ({ pageParam }) => getTwitchGamesPage(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    staleTime: 2 * 60_000,
    enabled: platform === "twitch" && twitchSignedIn,
  });
  const seen = new Set<number>();
  const kickAll = (categories.data?.pages ?? []).flatMap((p) => p.categories).filter((c) => !seen.has(c.id) && seen.add(c.id));
  const twitch = platform === "twitch";
  const twitchSeen = new Set<number>();
  const twitchAll = twitchSignedIn
    ? (twitchPaged.data?.pages ?? []).flatMap((p) => p.items).filter((c) => !twitchSeen.has(c.id) && twitchSeen.add(c.id))
    : (twitchCategories.data ?? []);
  const all = twitch ? twitchAll : kickAll;
  const loaded = twitch ? (twitchSignedIn ? twitchPaged.data : twitchCategories.data) !== undefined : categories.data !== undefined;
  const list: CategoryList = twitch
    ? twitchSignedIn
      ? {
          all,
          loaded,
          error: twitchPaged.error,
          refetch: () => void twitchPaged.refetch(),
          more: {
            active: twitchPaged.hasNextPage && !twitchPaged.isFetchingNextPage,
            loading: twitchPaged.isFetchingNextPage,
            load: () => void twitchPaged.fetchNextPage(),
          },
        }
      : { all, loaded, error: twitchCategories.error, refetch: () => void twitchCategories.refetch() }
    : {
        all,
        loaded,
        error: categories.error,
        refetch: () => void categories.refetch(),
        more: {
          active: categories.hasNextPage && !categories.isFetchingNextPage,
          loading: categories.isFetchingNextPage,
          load: () => void categories.fetchNextPage(),
        },
      };
  const watching = all.reduce((sum, c) => sum + c.viewers, 0);

  return (
    <Panel>
      <PageHeader
        title={t("Browse")}
        summary={loaded && <Figure value={formatViewers(watching)} label={t("watching right now")} live />}
        tools={
          <>
            <Segmented
              label={t("Platform")}
              value={platform}
              onChange={choosePlatform}
              options={[
                { value: "kick", label: "Kick", icon: <KickMark className="h-3 w-auto fill-[#53FC18]" /> },
                { value: "twitch", label: "Twitch", icon: <SocialIcon platform="twitch" className="size-3.5 text-[#a970ff]" /> },
              ]}
            />
            {tab === "categories" && <FilterField value={query} onChange={setQuery} placeholder={t("Find a category")} />}
            <Segmented
              label={t("Browse")}
              value={tab}
              onChange={select}
              options={[
                { value: "categories", label: t("Categories"), icon: <LayoutGrid className="size-3.5" /> },
                { value: "live", label: t("Live channels"), icon: <Radio className="size-3.5" /> },
              ]}
            />
          </>
        }
      >
        {tab === "categories" ? (
          <Chips categories={all} value={chip} onChange={setChip} />
        ) : (
          <LanguageChips value={language} onChange={setLanguage} />
        )}
      </PageHeader>
      <div className="flex flex-col gap-8 px-8 pb-8">
        {tab === "categories" ? (
          <Categories list={list} needle={query.trim().toLowerCase()} chip={chip} />
        ) : (
          <LiveStreamList key={platform} platform={platform} language={language} />
        )}
      </div>
    </Panel>
  );
}

const matchesChip = (category: Category, chip: string) => category.parent?.name === chip || category.tags.includes(chip);

/** The groups (Games, IRL…) and then the tags most categories on the page share. */
function Chips({ categories, value, onChange }: { categories: Category[]; value: string | null; onChange(chip: string | null): void }) {
  const groups = [...new Set(categories.flatMap((c) => (c.parent ? [c.parent.name] : [])))];
  const counts = new Map<string, number>();
  for (const tag of categories.flatMap((c) => c.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const tags = [...counts.entries()]
    .filter(([tag]) => !groups.includes(tag))
    .sort((a, b) => b[1] - a[1])
    .slice(0, TAG_CHIPS)
    .map(([tag]) => tag);
  const chips: Array<string | null> = [null, ...groups, ...tags];
  return (
    <div role="radiogroup" aria-label={t("Filter by tag")} className="flex flex-wrap gap-1.5">
      {chips.map((chip) => (
        <button
          key={chip ?? ""}
          type="button"
          role="radio"
          aria-checked={value === chip}
          onClick={() => onChange(chip)}
          className={cn(
            "h-[30px] rounded-full px-3 text-xs font-semibold transition-colors duration-150",
            value === chip
              ? "bg-paper text-ink"
              : "bg-white/[0.03] text-mist ring-1 ring-white/[0.07] hover:bg-white/[0.06] hover:text-paper",
          )}
        >
          {chip === null ? t("All") : t(chip)}
        </button>
      ))}
    </div>
  );
}

/** The categories of one platform: Kick's load page by page (`more`), Twitch's come as one page. */
interface CategoryList {
  all: Category[];
  loaded: boolean;
  error: unknown;
  refetch(): void;
  more?: { active: boolean; loading: boolean; load(): void };
}

function Categories({ list, needle, chip }: { list: CategoryList; needle: string; chip: string | null }) {
  const { all, more } = list;
  if (list.error && !list.loaded) {
    return (
      <div className="flex items-center gap-3 text-[0.8125rem] text-fog">
        {describeError(list.error)}
        <Button size="sm" onClick={list.refetch}>
          {t("Try again")}
        </Button>
      </div>
    );
  }
  if (!list.loaded) {
    return (
      <>
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
          {Array.from({ length: TOP_COUNT }, (_, i) => (
            <Skeleton key={i} className="h-[210px] rounded-2xl" />
          ))}
        </div>
        <CategoryGrid>
          {Array.from({ length: 16 }, (_, i) => (
            <CategoryCardSkeleton key={i} />
          ))}
        </CategoryGrid>
      </>
    );
  }

  // shortcut: filters the pages loaded so far, not all of Kick; Ctrl+K searches everything.
  const filtered = all.filter((c) => (!needle || c.name.toLowerCase().includes(needle)) && (!chip || matchesChip(c, chip)));
  const spotlight = !needle && !chip;
  const top = spotlight ? filtered.slice(0, TOP_COUNT) : [];
  const rest = spotlight ? filtered.slice(TOP_COUNT) : filtered;

  return (
    <>
      {top.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
          {top.map((category, i) => (
            <TopCategory key={category.id} category={category} rank={i + 1} />
          ))}
        </div>
      )}
      <section className="flex flex-col gap-4">
        <SectionTitle count={spotlight ? undefined : filtered.length}>{spotlight ? t("All categories") : t("Results")}</SectionTitle>
        {filtered.length === 0 ? (
          <p className="text-[0.8125rem] text-fog">{t("No category here matches. Ctrl+K searches all of Kick.")}</p>
        ) : (
          <CategoryGrid>
            {rest.map((category) => (
              <CategoryCard key={category.id} category={category} />
            ))}
          </CategoryGrid>
        )}
      </section>
      {/* Filtering stops the endless list: the filter only sees what is loaded, so loading more under it would jump around. */}
      {spotlight && more && <LoadMore active={more.active} loading={more.loading} onVisible={more.load} />}
    </>
  );
}

function CategoryGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-6">{children}</div>;
}

/** One of the three most watched: a wide card with its cover blurred behind it. */
function TopCategory({ category, rank }: { category: Category; rank: number }) {
  return (
    <Link
      href={`/category/${category.slug}`}
      className="group relative isolate flex h-[210px] items-end gap-4 overflow-hidden rounded-2xl bg-raised p-[18px] ring-1 ring-white/[0.07] outline-offset-4"
    >
      {category.bannerUrl && (
        <img
          src={category.bannerUrl}
          alt=""
          draggable={false}
          className="absolute inset-0 -z-20 size-full scale-125 object-cover blur-2xl saturate-150 transition-transform duration-500 ease-out-quick group-hover:scale-[1.3]"
        />
      )}
      <span className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/95 via-ink/40 to-ink/10" />
      <span className="aspect-[3/4] w-[84px] shrink-0 overflow-hidden rounded-[10px] bg-ink shadow-[0_10px_24px_-6px_rgb(0_0_0/0.6)] ring-1 ring-white/[0.12] transition-transform duration-200 ease-out-quick group-hover:-translate-y-1">
        {category.bannerUrl && <img src={category.bannerUrl} alt="" draggable={false} className="size-full object-cover" />}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-mono text-2xs text-signal">#{rank}</span>
        <span className="line-clamp-2 text-lg leading-tight font-semibold tracking-[-0.01em] text-paper">{category.name}</span>
        <span className="text-xs text-mist tabular">
          {formatViewers(category.viewers)} {t("watching")}
        </span>
      </span>
    </Link>
  );
}
