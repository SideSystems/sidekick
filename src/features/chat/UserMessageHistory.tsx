import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { ChevronDown } from "@/components/animate-ui/icons/chevron-down";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/format";
import { logInfo } from "@/lib/logger";
import { renderMessage, type Emote } from "@/kick/emotes";
import { describeError } from "@/kick/errors";
import { FIRST_CURSOR, getUserMessages, type LoggedMessage } from "@/kick/unofficial/userMessages";
import { EmoteStack } from "@/features/emotes/EmoteImage";
import { ChatText } from "./ChatLinks";
import { t } from "@/i18n";

const dayFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "numeric",
});
const monthFormat = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
});

/** Oldest first, like chat: the newest is at the bottom. Messages Kick gave no time for keep their place. */
function oldestFirst(messages: readonly LoggedMessage[]): LoggedMessage[] {
  const seen = new Set<string>();
  const unique = messages.filter((m) => !seen.has(m.id) && seen.add(m.id));
  return unique.sort((a, b) => (a.createdAt !== null && b.createdAt !== null ? a.createdAt - b.createdAt : 0));
}

/** The month a message belongs to, to start a new section when it changes. Null when its time is unknown. */
const monthOf = (message: LoggedMessage): string | null => {
  if (message.createdAt === null) return null;
  const date = new Date(message.createdAt);
  return `${date.getFullYear()}-${date.getMonth()}`;
};

/**
 * Everything a chatter ever wrote in this channel, for a moderator: the oldest at the top and the newest at the bottom, like
 * chat. It opens at the bottom, and reaching the top loads older messages on its own, without moving what is on screen.
 * Months are told apart by a heading that stays at the top while its section scrolls by. Kick keeps this log; the card's
 * "recent messages" only know what this window has seen.
 */
export function UserMessageHistory({
  slug,
  channelId,
  userId,
  words,
  embedded = false,
}: {
  slug: string;
  channelId: number;
  userId: number;
  words: ReadonlyMap<string, Emote>;
  /** Always open, without its own frame and heading: it fills a tab of the card. */
  embedded?: boolean;
}) {
  const [expanded, setOpen] = useState(false);
  const open = embedded || expanded;
  const query = useInfiniteQuery({
    queryKey: ["user-messages", channelId, userId],
    enabled: open,
    initialPageParam: FIRST_CURSOR,
    queryFn: async ({ pageParam }) => {
      const page = await getUserMessages(channelId, userId, pageParam);
      // The shape (field names only) and what came of it: a report can then say whether Kick sent what was expected.
      logInfo(
        `user messages: ${slug} user=${userId} cursor=${pageParam} ${page.shape} read=${page.messages.length} skipped=${page.skipped} next=${page.cursor ? "yes" : "no"}`,
      );
      return page;
    },
    getNextPageParam: (last) => last.cursor ?? undefined,
    staleTime: 60_000,
  });

  const pages = query.data?.pages ?? [];
  const messages = oldestFirst(pages.flatMap((page) => page.messages));
  const skipped = pages.reduce((sum, page) => sum + page.skipped, 0);

  const listRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  /** Where the list stood when older messages were asked for, so that they can be put in above without a jump. */
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const atBottomFirst = useRef(true);

  const loadOlder = () => {
    const list = listRef.current;
    if (list) anchor.current = { height: list.scrollHeight, top: list.scrollTop };
    void query.fetchNextPage();
  };

  // Opened: at the newest. Older messages put in above: what was on screen stays where it was.
  useEffect(() => {
    if (!open) atBottomFirst.current = true;
  }, [open]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (anchor.current) {
      list.scrollTop = list.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
    } else if (atBottomFirst.current && messages.length > 0) {
      list.scrollTop = list.scrollHeight;
      atBottomFirst.current = false;
    }
  }, [open, messages.length]);

  // Reaching the top asks for older messages; after each page the check is made again, so a short list fills up.
  const hasNextPage = query.hasNextPage;
  const fetching = query.isFetchingNextPage;
  useEffect(() => {
    const list = listRef.current;
    const top = topRef.current;
    if (!open || !list || !top || !hasNextPage || fetching || atBottomFirst.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadOlder();
      },
      { root: list, rootMargin: "120px 0px 0px 0px" },
    );
    observer.observe(top);
    return () => observer.disconnect();
  });

  let previousMonth: string | null = null;
  return (
    <div className={embedded ? undefined : "mx-3 mb-3 rounded-xl bg-ink/50 ring-1 ring-white/[0.04]"}>
      {!embedded && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase transition-colors hover:text-paper"
        >
          <History className="size-3.5 shrink-0" />
          <span className="flex-1">
            {open && messages.length > 0
              ? t("All messages · {length}{v2}", { length: messages.length, v2: hasNextPage ? "+" : "" })
              : t("All messages")}
          </span>
          <ChevronDown
            animateOnHover
            animateOnTap
            className={cn("size-3.5 shrink-0 transition-transform duration-150", open && "rotate-180")}
          />
        </button>
      )}

      {open && (
        <div className={embedded ? undefined : "border-t border-white/[0.04]"}>
          {query.isPending ? (
            <p className="px-3 py-3 text-xs text-fog">{t("Loading what they wrote…")}</p>
          ) : query.isError && messages.length === 0 ? (
            <div className="flex flex-col items-start gap-1.5 px-3 py-2.5">
              <p className="text-xs text-alert" role="alert">
                {describeError(query.error)}
              </p>
              <button type="button" onClick={() => void query.refetch()} className="text-xs font-semibold text-signal hover:underline">
                {t("Try again")}
              </button>
            </div>
          ) : messages.length === 0 ? (
            <p className="px-3 py-3 text-xs text-fog">
              {skipped > 0 ? t("Kick sent messages in a format SideKick cannot read yet.") : t("They have not written anything here.")}
            </p>
          ) : (
            <div
              ref={listRef}
              data-lenis-prevent
              className={cn(
                "h-64 overflow-y-auto overscroll-contain px-3 pb-2 text-[0.8125rem] leading-snug",
                embedded && "rounded-xl bg-ink/50",
              )}
              data-selectable
            >
              <div ref={topRef} aria-hidden className="h-px" />
              <p className="py-2 text-center text-2xs text-fog" role="status">
                {fetching
                  ? t("Loading older messages…")
                  : hasNextPage
                    ? t("Scroll up for older messages")
                    : t("That is the start: everything Kick has.")}
                {query.isError && <span className="block text-alert">{describeError(query.error)}</span>}
                {skipped > 0 && (
                  <span className="block">
                    {skipped} {t("could not be read.")}
                  </span>
                )}
              </p>
              {messages.map((message) => {
                const month = monthOf(message);
                const heading = month !== null && month !== previousMonth;
                if (month !== null) previousMonth = month;
                return (
                  <Fragment key={message.id}>
                    {heading && message.createdAt !== null && (
                      <h4 className="sticky top-0 z-10 -mx-3 bg-ink/95 px-3 py-1 text-[0.625rem] font-semibold tracking-[0.08em] text-signal uppercase">
                        {monthFormat.format(message.createdAt)}
                      </h4>
                    )}
                    <div className="flex gap-2 py-[3px] break-words text-paper/90">
                      <time className="w-[6.75rem] shrink-0 whitespace-nowrap pt-px font-mono text-[0.625rem] leading-[1.125rem] text-fog tabular">
                        {message.createdAt !== null ? `${dayFormat.format(message.createdAt)} ${formatClock(message.createdAt)}` : "·"}
                      </time>
                      <span className="min-w-0 flex-1">
                        {renderMessage(message.parts, words).map((part, i) =>
                          part.type === "text" ? <ChatText key={i} text={part.text} /> : <EmoteStack key={i} emotes={part.emotes} />,
                        )}
                      </span>
                    </div>
                  </Fragment>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
