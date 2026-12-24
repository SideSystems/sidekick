import { useEffect, useRef, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { StreamCardSkeleton, StreamCardView } from "@/features/channel/StreamCardView";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { FEATURED_LANGUAGES } from "@/kick/unofficial/featured";
import { getLivestreams } from "@/kick/unofficial/categories";
import type { Platform } from "@/lib/channelKey";
import { getTwitchStreams, getTwitchStreamsPage } from "@/platforms/twitch/directory";
import { useTwitchSession } from "@/platforms/twitch/session";
import type { LiveStream } from "@/kick/types";
import { t } from "@/i18n";

const SKELETONS = 8;

export function StreamGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-5 gap-y-7 [[data-bp]_&]:grid-cols-[repeat(auto-fill,minmax(24rem,1fr))] [[data-bp]_&]:gap-y-9">
      {children}
    </div>
  );
}

/** Calls `onVisible` when the sentinel scrolls into view (infinite lists). */
export function LoadMore({ onVisible, active, loading }: { onVisible(): void; active: boolean; loading: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  useEffect(() => {
    callback.current = onVisible;
  }, [onVisible]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && callback.current(), { rootMargin: "600px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);
  return (
    <div ref={ref} className="flex h-12 items-center justify-center">
      {loading && <span className="size-5 animate-spin rounded-full border-2 border-seam-strong border-t-signal" />}
    </div>
  );
}

/** "All" plus the home page's languages, as chips. `null` = all languages. */
export function LanguageChips({ value, onChange }: { value: string | null; onChange(code: string | null): void }) {
  const options: Array<{ code: string | null; label: string }> = [{ code: null, label: "All" }, ...FEATURED_LANGUAGES];
  return (
    <div role="radiogroup" aria-label={t("Language")} className="flex flex-wrap gap-1 rounded-xl bg-ink/60 p-1 ring-1 ring-white/[0.04]">
      {options.map((option) => {
        const selected = option.code === value;
        return (
          <button
            key={option.code ?? "all"}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.code)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150",
              selected ? "bg-signal text-signal-ink" : "text-fog hover:bg-hover hover:text-paper",
            )}
          >
            {t(option.label)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Live streams by viewers (optionally in one category), loading more as you scroll. On Twitch the category is its Twitch slug
 * ("just-chatting") and id; signed out of Twitch the list is one page (its anonymous API doesn't page).
 */
export function LiveStreamList({
  categoryId,
  twitchGame,
  twitchGameId,
  language,
  platform = "kick",
}: {
  categoryId?: number;
  twitchGame?: string;
  twitchGameId?: number;
  language: string | null;
  platform?: Platform;
}) {
  const signedIn = useTwitchSession((s) => s.phase === "signed-in");
  if (platform === "kick") return <KickStreamList categoryId={categoryId} language={language} />;
  return signedIn ? (
    <TwitchPagedStreamList gameId={twitchGameId} language={language} />
  ) : (
    <TwitchStreamList game={twitchGame} language={language} />
  );
}

function TwitchStreamList({ game, language }: { game?: string; language: string | null }) {
  const query = useQuery({
    queryKey: ["twitch-streams", game ?? "all", language ?? "all"],
    queryFn: () => getTwitchStreams({ game, language }),
    staleTime: 60_000,
  });
  if (query.error && !query.data) return <ListError error={query.error} retry={() => void query.refetch()} />;
  return <Streams streams={query.data} />;
}

function TwitchPagedStreamList({ gameId, language }: { gameId?: number; language: string | null }) {
  const query = useInfiniteQuery({
    queryKey: ["twitch-streams-paged", gameId ?? "all", language ?? "all"],
    queryFn: ({ pageParam }) => getTwitchStreamsPage({ gameId, language, after: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    staleTime: 60_000,
  });
  if (query.error && !query.data) return <ListError error={query.error} retry={() => void query.refetch()} />;
  const seen = new Set<string>();
  const streams = query.data?.pages.flatMap((p) => p.items).filter((s) => !seen.has(s.slug) && seen.add(s.slug));
  return (
    <>
      <Streams streams={streams} />
      <LoadMore
        active={query.hasNextPage && !query.isFetchingNextPage}
        loading={query.isFetchingNextPage}
        onVisible={() => void query.fetchNextPage()}
      />
    </>
  );
}

/** The grid, skeletons while `streams` is undefined. */
function Streams({ streams }: { streams: LiveStream[] | undefined }) {
  return (
    <>
      <StreamGrid>
        {streams
          ? streams.map((stream) => <StreamCardView key={stream.slug} stream={stream} />)
          : Array.from({ length: SKELETONS }, (_, i) => <StreamCardSkeleton key={i} />)}
      </StreamGrid>
      {streams?.length === 0 && <p className="text-[0.8125rem] text-fog">{t("Nobody is live here right now.")}</p>}
    </>
  );
}

function ListError({ error, retry }: { error: unknown; retry(): void }) {
  return (
    <div className="flex items-center gap-3 text-[0.8125rem] text-fog">
      {describeError(error)}
      <Button size="sm" onClick={retry}>
        {t("Try again")}
      </Button>
    </div>
  );
}

function KickStreamList({ categoryId, language }: { categoryId?: number; language: string | null }) {
  const query = useInfiniteQuery({
    queryKey: ["livestreams", categoryId ?? "all", language ?? "all"],
    queryFn: ({ pageParam }) => getLivestreams({ categoryId, language, after: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    staleTime: 60_000,
  });

  if (query.error && !query.data) return <ListError error={query.error} retry={() => void query.refetch()} />;

  // The cursor can repeat a stream that moved between pages; show each once.
  const seen = new Set<string>();
  const streams = (query.data?.pages ?? []).flatMap((p) => p.streams).filter((s) => !seen.has(s.slug) && seen.add(s.slug));

  return (
    <>
      <StreamGrid>
        {query.data
          ? streams.map((stream) => <StreamCardView key={stream.slug} stream={stream} />)
          : Array.from({ length: SKELETONS }, (_, i) => <StreamCardSkeleton key={i} />)}
      </StreamGrid>
      {query.data && streams.length === 0 && <p className="text-[0.8125rem] text-fog">{t("Nobody is live here right now.")}</p>}
      <LoadMore
        active={query.hasNextPage && !query.isFetchingNextPage}
        loading={query.isFetchingNextPage}
        onVisible={() => void query.fetchNextPage()}
      />
    </>
  );
}
