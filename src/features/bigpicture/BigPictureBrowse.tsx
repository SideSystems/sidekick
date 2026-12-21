import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { getCategories } from "@/kick/unofficial/categories";
import { FEATURED_LANGUAGES } from "@/kick/unofficial/featured";
import { CategoryCard, CategoryCardSkeleton } from "@/features/categories/CategoryCard";
import { LiveStreamList, LoadMore } from "@/features/categories/browseParts";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { BigPicturePage, PageTitle, Pills } from "./BigPictureParts";
import { t } from "@/i18n";

type Tab = "categories" | "live";

/** Remembered while the app runs, like the regular Browse. */
let lastTab: Tab = "categories";

const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "categories", label: "Categories" },
  {
    value: "live",
    get label() {
      return t("Live channels");
    },
  },
];

/** Browse in Big Picture: posters of every category, or every live channel, in big tiles. */
export function BigPictureBrowse() {
  const [tab, setTab] = useState<Tab>(lastTab);
  return (
    <BigPicturePage>
      <PageTitle title={t("Browse")} subtitle={t("Everything that is live on Kick")}>
        <Pills
          label={t("Browse")}
          value={tab}
          options={TABS}
          onChange={(next) => {
            lastTab = next;
            setTab(next);
          }}
        />
      </PageTitle>
      {tab === "categories" ? <Categories /> : <LiveChannels />}
    </BigPicturePage>
  );
}

function Categories() {
  const query = useInfiniteQuery({
    queryKey: ["categories"],
    queryFn: ({ pageParam }) => getCategories(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length + 1 : undefined),
    staleTime: 2 * 60_000,
  });

  if (query.error && !query.data) {
    return (
      <div className="flex items-center gap-3 text-lg text-fog">
        {describeError(query.error)}
        <Button onClick={() => void query.refetch()}>{t("Try again")}</Button>
      </div>
    );
  }

  const seen = new Set<number>();
  const categories = (query.data?.pages ?? []).flatMap((p) => p.categories).filter((c) => !seen.has(c.id) && seen.add(c.id));
  return (
    <>
      <div className="-m-3 grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-6 gap-y-9 p-3">
        {query.data
          ? categories.map((category) => <CategoryCard key={category.id} category={category} />)
          : Array.from({ length: 12 }, (_, i) => <CategoryCardSkeleton key={i} />)}
      </div>
      <LoadMore
        active={query.hasNextPage && !query.isFetchingNextPage}
        loading={query.isFetchingNextPage}
        onVisible={() => void query.fetchNextPage()}
      />
    </>
  );
}

function LiveChannels() {
  const language = useSettings((s) => s.browseLanguage);
  const setLanguage = (code: string | null) => updateSettings({ browseLanguage: code });
  const options: Array<{ value: string | null; label: string }> = [
    { value: null, label: "All" },
    ...FEATURED_LANGUAGES.map((l) => ({ value: l.code as string | null, label: l.label })),
  ];
  return (
    <div className="flex flex-col gap-6">
      <Pills label={t("Language")} value={language} options={options} onChange={setLanguage} />
      <div className="-m-3 p-3">
        <LiveStreamList language={language} />
      </div>
    </div>
  );
}
