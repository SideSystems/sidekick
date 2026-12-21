import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { searchKick, type SearchCategory } from "@/kick/unofficial/search";
import { t } from "@/i18n";

const MAX_SUGGESTIONS = 6;
const TYPING_PAUSE_MS = 200;

/**
 * Categories matching what a moderator has typed after /category, from Kick's own search. The search waits for a pause in typing,
 * and one result that is already typed out in full needs no suggestion.
 */
export function useCategorySuggestions(query: string | null): SearchCategory[] {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (query === null) {
      setSettled(null);
      return;
    }
    const timer = setTimeout(() => setSettled(query), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const results = useQuery({
    queryKey: ["category-suggestions", settled?.toLowerCase()],
    queryFn: () => searchKick(settled as string),
    enabled: settled !== null,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (query === null || settled === null) return [];
  const found = (results.data?.categories ?? []).slice(0, MAX_SUGGESTIONS);
  // Typed out in full already: nothing left to suggest.
  return found.length === 1 && found[0]?.name.toLowerCase() === query.toLowerCase() ? [] : found;
}

/** The suggestions strip above the message box. Mouse down keeps the message box focused. */
export function CategorySuggestions({
  categories,
  active,
  onPick,
}: {
  categories: readonly SearchCategory[];
  active: number;
  onPick(index: number): void;
}) {
  return (
    <ul
      role="listbox"
      aria-label={t("Categories")}
      className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      {categories.map((category, index) => (
        <li key={category.slug} role="option" aria-selected={index === active}>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onPick(index)}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
              index === active ? "bg-hover text-paper" : "text-mist hover:bg-hover",
            )}
          >
            {category.thumbnailUrl ? (
              <img
                src={category.thumbnailUrl}
                alt=""
                loading="lazy"
                draggable={false}
                referrerPolicy="no-referrer"
                className="h-8 w-6 shrink-0 rounded object-cover"
              />
            ) : (
              <span className="h-8 w-6 shrink-0 rounded bg-raised" aria-hidden />
            )}
            <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
