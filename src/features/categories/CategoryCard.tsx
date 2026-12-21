import { memo, useState } from "react";
import { Link } from "wouter";
import { formatViewers } from "@/lib/format";
import { Skeleton } from "@/components/Skeleton";
import type { Category } from "@/kick/unofficial/categories";
import { t } from "@/i18n";

/** Portrait cover, like kick.com's Browse grid: hover lifts it and lights the green edge. */
export const CategoryCard = memo(function CategoryCard({ category }: { category: Category }) {
  const [failed, setFailed] = useState(false);
  return (
    <Link href={`/category/${category.slug}`} className="group flex flex-col gap-2 rounded-xl bp-card outline-offset-4">
      <div className="bp-thumb relative aspect-[3/4] overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-[transform,translate,scale,box-shadow] duration-150 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)]">
        {category.bannerUrl && !failed ? (
          <img
            src={category.bannerUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailed(true)}
            className="size-full object-cover transition-transform duration-300 ease-out-quick group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-gradient-to-br from-raised to-ink p-3 text-center text-[0.8125rem] font-semibold text-mist">
            {category.name}
          </div>
        )}
        {category.mature && (
          <span className="absolute top-2 left-2 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-mist">
            18+
          </span>
        )}
        {/* Unknown for some of Home's recommended categories: no "0 watching" then. */}
        {category.viewers > 0 && (
          <span
            className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper tabular"
            aria-label={`${formatViewers(category.viewers)} ${t("watching")}`}
          >
            <span className="size-1.5 rounded-full bg-signal" />
            {formatViewers(category.viewers)}
          </span>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p
          className="truncate text-[0.8125rem] font-semibold text-paper transition-colors duration-150 bp-title group-hover:text-signal"
          title={category.name}
        >
          {category.name}
        </p>
        {category.tags.length > 0 && (
          <div className="mt-1.5 flex gap-1 overflow-hidden">
            {category.tags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-[0.625rem] font-medium text-mist ring-1 ring-white/[0.04]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
});

export function CategoryCardSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      <Skeleton className="aspect-[3/4] w-full rounded-xl" />
      <Skeleton className="h-3.5 w-4/5" />
      <Skeleton className="h-3 w-2/5" />
    </div>
  );
}
