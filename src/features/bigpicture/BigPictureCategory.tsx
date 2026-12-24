import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { formatViewers } from "@/lib/format";
import { describeError } from "@/kick/errors";
import { getCategory } from "@/kick/unofficial/categories";
import { FEATURED_LANGUAGES } from "@/kick/unofficial/featured";
import { FollowCategory } from "@/features/categories/FollowCategory";
import { LiveStreamList } from "@/features/categories/browseParts";
import { BigPicturePage, Pills } from "./BigPictureParts";
import { t } from "@/i18n";

const LANGUAGES: Array<{ value: string | null; label: string }> = [
  { value: null, label: "All" },
  ...FEATURED_LANGUAGES.map((l) => ({ value: l.code as string | null, label: l.label })),
];

/** One category in Big Picture: the poster large with what it is, then every live channel in it as big tiles. */
export function BigPictureCategory({ slug }: { slug: string }) {
  const category = useQuery({ queryKey: ["category", slug], queryFn: () => getCategory(slug), staleTime: 2 * 60_000 });
  const [language, setLanguage] = useState<string | null>(null);
  const data = category.data;

  if (data === null) {
    return (
      <BigPicturePage>
        <Notice title={t("No category called “{slug}”", { slug: slug })}>{t("It may have been renamed. Find it in Browse.")}</Notice>
      </BigPicturePage>
    );
  }

  return (
    <BigPicturePage>
      {category.error ? (
        <p className="text-lg text-fog">{describeError(category.error)}</p>
      ) : (
        <header className="relative isolate flex gap-10 pt-2 pb-8">
          {data?.bannerUrl && (
            // The cover's own colours glow softly behind it. The glow fades out inside its own box, so the page's edge never cuts it.
            <img
              src={data.bannerUrl}
              alt=""
              draggable={false}
              className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-[36rem] object-cover opacity-60 blur-[40px] saturate-150 [mask-image:radial-gradient(closest-side,black_35%,transparent)]"
            />
          )}
          {data ? (
            <div className="aspect-[3/4] w-52 shrink-0 overflow-hidden rounded-2xl bg-raised shadow-[0_30px_70px_-20px_rgb(0_0_0/0.9)] ring-1 ring-white/15">
              {data.bannerUrl && <img src={data.bannerUrl} alt="" draggable={false} className="size-full object-cover" />}
            </div>
          ) : (
            <Skeleton className="aspect-[3/4] w-52 shrink-0 rounded-2xl" />
          )}
          <div className="flex min-w-0 flex-col justify-end gap-3 pb-1">
            {data ? (
              <>
                {data.parent && (
                  <span className="w-fit rounded-full bg-raised px-4 py-1 text-sm font-medium text-mist ring-1 ring-white/[0.06]">
                    {data.parent.icon} {data.parent.name}
                  </span>
                )}
                <h1 className="font-display text-6xl leading-none font-bold tracking-[-0.035em] text-paper">{data.name}</h1>
                <p className="text-xl text-mist">
                  <span className="font-semibold text-signal tabular">{formatViewers(data.viewers)}</span> {t("watching")}
                  {data.followers !== null && (
                    <>
                      <span className="text-fog"> · </span>
                      <span className="font-semibold text-paper tabular">{formatViewers(data.followers)}</span> {t("followers")}
                    </>
                  )}
                </p>
                {data.tags.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {data.tags.map((tag) => (
                      <span key={tag} className="rounded-full bg-raised px-3.5 py-1 text-sm font-medium text-mist ring-1 ring-white/[0.06]">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                {data.description && <p className="line-clamp-2 max-w-3xl text-base leading-relaxed text-fog">{t(data.description)}</p>}
                <div className="mt-1 flex w-fit items-center gap-3 p-1">
                  <FollowCategory category={data} />
                </div>
              </>
            ) : (
              <>
                <Skeleton className="h-14 w-96" />
                <Skeleton className="h-6 w-64" />
              </>
            )}
          </div>
        </header>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6">
        <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t("Live channels")}</h2>
        <Pills label={t("Language")} value={language} options={LANGUAGES} onChange={setLanguage} />
      </div>
      <div className="-m-3 p-3">{data && <LiveStreamList categoryId={data.id} language={language} />}</div>
    </BigPicturePage>
  );
}
