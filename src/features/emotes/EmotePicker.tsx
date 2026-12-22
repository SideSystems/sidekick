import {
  Fragment,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Gem, Smile, MouseLeft, MouseRight } from "lucide-react";
import { ChevronDown } from "@/components/animate-ui/icons/chevron-down";
import { Clock } from "@/components/animate-ui/icons/clock";
import { Lock } from "@/components/animate-ui/icons/lock";
import { Search } from "@/components/animate-ui/icons/search";
import { Settings } from "@/components/animate-ui/icons/settings";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { Star } from "@/components/animate-ui/icons/star";
import { UserRound } from "@/components/animate-ui/icons/user-round";
import { emoteKey, searchEmotes, SOURCE_LABELS, type Emote, type EmoteSet, type EmoteSource } from "@/kick/emotes";
import { SevenTvMark } from "@/features/chat/EmoteChangeRow";
import { SocialIcon } from "@/components/SocialIcon";
import { cn } from "@/lib/cn";
import { EmotePicture } from "./EmoteImage";
import { openSettings } from "@/app/ui";
import { frequentlyUsed, toggleFavorite, useEmoteUsage } from "./emoteUsage";
import { useCatalog } from "./useEmoteCatalog";
import { t } from "@/i18n";

const FREQUENT_COUNT = 32;
const SEARCH_LIMIT = 240;
const WIDTH = 440;
const MAX_HEIGHT = 560;
const MIN_HEIGHT = 300;

interface Section {
  id: string;
  label: string;
  icon: ReactNode;
  emotes: Emote[];
  /** Shown instead of an empty grid. */
  emptyHint?: ReactNode;
  /** A channel's set (this channel or a sub), grouped together in the rail. */
  channel?: boolean;
}

/** Collapsed sections stay collapsed for the session. */
const collapsed = new Set<string>();

const BADGE: Record<EmoteSource, string> = {
  kick: "bg-raised text-paper",
  "7tv-channel": "bg-[#4fc2f8]/12 text-[#4fc2f8]",
  "7tv-global": "bg-[#4fc2f8]/12 text-[#4fc2f8]",
  "7tv-personal": "bg-[#4fc2f8]/12 text-[#4fc2f8]",
  twitch: "bg-[#9146FF]/12 text-[#9146FF]",
  bttv: "bg-[#d50014]/12 text-[#d50014]",
  ffz: "bg-raised text-paper",
};

function SetIcon({ set }: { set: EmoteSet }) {
  if (set.iconUrl) return <img src={set.iconUrl} alt="" className="size-[22px] rounded-full object-cover" />;
  if (set.source === "7tv-global") return <SevenTvMark className="h-[14px] w-auto fill-[#4fc2f8]" />;
  if (set.source === "twitch") return <SocialIcon platform="twitch" className="size-[18px] text-[#a970ff]" />;
  // The providers' own logos, from their CDNs (allowed by the CSP's img-src).
  if (set.source === "bttv") return <img src="https://cdn.betterttv.net/assets/logos/bttv_logo.png" alt="" className="size-[20px]" />;
  if (set.source === "ffz") return <img src="https://cdn.frankerfacez.com/static/logo.png" alt="" className="size-[20px] rounded-md" />;
  if (set.source === "7tv-channel") return <UserRound animateOnHover animateOnTap className="size-[18px]" />;
  if (set.source === "7tv-personal") return <Sparkles animateOnHover animateOnTap className="size-[18px]" />;
  if (set.label === "Emojis") return <Smile className="size-[18px]" />;
  if (set.label === "Collectibles") return <Gem className="size-[18px]" />;
  // Kick's global set.
  return (
    <span className="flex size-[22px] items-center justify-center rounded-md bg-signal text-[0.6875rem] leading-none font-black text-signal-ink">
      K
    </span>
  );
}

/** Rail groups, split by a divider: yours (recent, favourites), channels, then providers. */
function railGroup(section: Section): number {
  if (section.id === "frequent" || section.id === "favorites") return 0;
  return section.channel ? 1 : 2;
}

/** A mouse button as a key (left click, or right with `right`). */
function MouseKey({ right = false }: { right?: boolean }) {
  const Icon = right ? MouseRight : MouseLeft;
  return (
    <Kbd>
      <Icon className="size-3.5" strokeWidth={2} aria-label={right ? t("right-click") : t("click")} />
    </Kbd>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-seam-strong bg-raised px-1.5 align-middle font-sans text-[0.6875rem] leading-none font-semibold text-paper shadow-[inset_0_-1.5px_0_var(--color-seam-strong)]">
      {children}
    </kbd>
  );
}

/** Fixed position above the composer, right-aligned with it, kept inside the window. */
export function usePanelPosition(anchorRef: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState<{ right: number; bottom: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(WIDTH, window.innerWidth - 16);
      setBox({
        width,
        right: Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - width - 8)),
        bottom: window.innerHeight - rect.top + 8,
        height: Math.max(Math.min(MIN_HEIGHT, rect.top - 16), Math.min(MAX_HEIGHT, rect.top - 16)),
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anchorRef]);
  return box;
}

/**
 * Emote picker above the composer: search, a row of set
 * tabs, collapsible sections (frequently used, favourites, then every set),
 * and a preview footer. Click to insert; Ctrl+click or right-click to
 * favourite. Locked sub emotes show, but can't be used — same as Kick's own picker.
 */
export function EmotePicker({
  onPick,
  onClose,
  notice,
}: {
  onPick(emote: Emote): void;
  onClose(): void;
  /** Shown above the emotes. */
  notice?: ReactNode;
}) {
  const catalog = useCatalog();
  const favorites = useEmoteUsage((s) => s.favorites);
  const used = useEmoteUsage((s) => s.used);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim());
  const [hovered, setHovered] = useState<Emote | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [, rerender] = useState(0);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const box = usePanelPosition(anchorRef);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // The toggle button handles its own clicks.
      if (!rootRef.current?.contains(target) && !target.closest("[data-emote-picker-toggle]")) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const favoriteKeys = useMemo(() => new Set(favorites), [favorites]);

  const sections = useMemo<Section[]>(() => {
    const remaining = new Set(favorites);
    const favoriteEmotes: Emote[] = [];
    for (const emote of catalog.sets.flatMap((s) => s.emotes)) {
      if (remaining.delete(emoteKey(emote))) favoriteEmotes.push(emote); // delete: each favourite once
    }
    const result: Section[] = [];
    const frequent = frequentlyUsed(catalog.usable, used, FREQUENT_COUNT);
    if (frequent.length)
      result.push({
        id: "frequent",
        label: t("Frequently used"),
        icon: <Clock animateOnHover animateOnTap className="size-[18px]" />,
        emotes: frequent,
      });
    result.push({
      id: "favorites",
      label: "Favourites",
      icon: <Star animateOnHover animateOnTap className="size-[18px]" />,
      emotes: favoriteEmotes,
      emptyHint: (
        <>
          <Kbd>{t("Ctrl")}</Kbd> + <MouseKey /> {t("any emote to pin it here and to the quick bar.")}
        </>
      ),
    });
    for (const set of catalog.sets) {
      if (set.emotes.length)
        result.push({ id: set.id, label: set.label, icon: <SetIcon set={set} />, emotes: set.emotes, channel: set.iconUrl !== null });
    }
    return result;
  }, [catalog, favorites, used]);

  const results = useMemo(() => {
    if (!deferredQuery) return null;
    const seen = new Set<string>();
    const all = catalog.sets.flatMap((s) => s.emotes).filter((e) => !seen.has(emoteKey(e)) && seen.add(emoteKey(e)));
    return searchEmotes(all, deferredQuery, SEARCH_LIMIT);
  }, [catalog, deferredQuery]);

  const usableCount = useMemo(() => {
    const keys = new Set<string>();
    for (const set of catalog.sets) for (const e of set.emotes) if (!e.locked) keys.add(emoteKey(e));
    return keys.size;
  }, [catalog]);

  // Highlight the tab of the section at the top of the list (rAF-throttled so scroll doesn't measure every tick).
  const syncFrame = useRef(0);
  const syncActiveNow = () => {
    syncFrame.current = 0;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const top = scroller.getBoundingClientRect().top;
    let current: string | null = sections[0]?.id ?? null;
    for (const section of sections) {
      const el = sectionRefs.current.get(section.id);
      if (el && el.getBoundingClientRect().top - top <= 8) current = section.id;
    }
    setActive((prev) => (prev === current ? prev : current));
  };
  const syncActive = () => {
    if (!syncFrame.current) syncFrame.current = requestAnimationFrame(syncActiveNow);
  };
  useEffect(() => {
    syncActiveNow();
    return () => {
      cancelAnimationFrame(syncFrame.current);
      syncFrame.current = 0;
    };
  }, [sections]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the active set's button in view as the list scrolls.
  useEffect(() => {
    if (active) railRef.current?.querySelector(`[data-set="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const jumpTo = (id: string) => {
    const scroller = scrollRef.current;
    const el = sectionRefs.current.get(id);
    if (!scroller || !el) return;
    const offset = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: scroller.scrollTop + offset, behavior: "smooth" });
    setActive(id);
  };

  const toggleSection = (id: string) => {
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    rerender((n) => n + 1);
  };

  const pick = useCallback(
    (emote: Emote) => {
      if (!emote.locked) onPick(emote);
    },
    [onPick],
  );

  const grid = (emotes: readonly Emote[]) => <EmoteGrid emotes={emotes} favoriteKeys={favoriteKeys} onPick={pick} onHover={setHovered} />;

  const sectionView = (section: Section) => {
    const isCollapsed = collapsed.has(section.id) && !results;
    return (
      <section
        key={section.id}
        className="[content-visibility:auto] [contain-intrinsic-size:auto_220px]"
        ref={(el) => {
          if (el) sectionRefs.current.set(section.id, el);
          else sectionRefs.current.delete(section.id);
        }}
      >
        <button
          type="button"
          onClick={() => toggleSection(section.id)}
          aria-expanded={!isCollapsed}
          className="sticky top-0 z-10 flex w-full items-center gap-2 bg-graphite px-3 pt-2.5 pb-1.5 text-left text-xs font-semibold text-mist transition-colors hover:text-paper"
        >
          {t(section.label)}
          <span className="font-medium text-fog tabular">{section.emotes.length}</span>
          <ChevronDown
            animateOnHover
            animateOnTap
            className={cn("ml-auto size-4 text-fog transition-transform duration-200", isCollapsed && "-rotate-90")}
          />
        </button>
        {!isCollapsed &&
          (section.emotes.length === 0 && section.emptyHint ? (
            <p className="mx-3 mt-0.5 mb-2 rounded-lg bg-raised p-3 text-center text-xs leading-relaxed text-fog">{section.emptyHint}</p>
          ) : (
            grid(section.emotes)
          ))}
      </section>
    );
  };

  return (
    <>
      <span ref={anchorRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {box &&
        createPortal(
          <div
            ref={rootRef}
            role="dialog"
            aria-label={t("Emotes")}
            data-escape-layer
            style={{ right: box.right, bottom: box.bottom, width: box.width, height: box.height }}
            className="fixed z-50 flex origin-bottom-right flex-col overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
          >
            <div className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-2">
              <label className="flex h-10 flex-1 items-center gap-2.5 rounded-lg bg-raised px-3 ring-1 ring-white/[0.04] transition-shadow focus-within:ring-signal-line">
                <Search animateOnHover animateOnTap className="size-4 shrink-0 text-fog" />
                <input
                  autoFocus
                  value={query}
                  spellCheck={false}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    const first = results?.find((r) => !r.locked);
                    if (e.key === "Enter" && first) {
                      e.preventDefault();
                      pick(first);
                    }
                  }}
                  placeholder={t("Search emotes")}
                  aria-label={t("Search emotes")}
                  className="min-w-0 flex-1 bg-transparent text-[0.8125rem] text-paper outline-none placeholder:text-fog"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openSettings("emotes");
                }}
                aria-label={t("Emote settings")}
                title={t("Emote settings")}
                className="flex size-10 items-center justify-center rounded-lg text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <Settings animateOnHover animateOnTap className="size-[18px]" />
              </button>
            </div>

            {notice && <div className="border-t border-seam px-3 py-2">{notice}</div>}
            <div className="flex min-h-0 flex-1 border-t border-seam">
              {!results && (
                // Sets down the side: scrolls with the wheel however many subs there are.
                <nav
                  ref={railRef}
                  role="tablist"
                  aria-label={t("Emote sets")}
                  aria-orientation="vertical"
                  className="flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-seam py-2 [scrollbar-width:none]"
                >
                  {sections.map((section, i) => (
                    <Fragment key={section.id}>
                      {i > 0 && railGroup(sections[i - 1] as Section) !== railGroup(section) && (
                        <span aria-hidden className="my-1 h-px w-6 shrink-0 bg-seam-strong" />
                      )}
                      <button
                        type="button"
                        role="tab"
                        data-set={section.id}
                        aria-selected={active === section.id}
                        title={t(section.label)}
                        data-tip-side="right"
                        aria-label={t(section.label)}
                        onClick={() => jumpTo(section.id)}
                        className={cn(
                          "relative flex size-9 shrink-0 items-center justify-center rounded-lg transition-[background-color,color,box-shadow,transform,translate,scale] duration-100 active:scale-95",
                          active === section.id ? "bg-raised text-signal ring-1 ring-signal" : "text-mist hover:bg-hover hover:text-paper",
                        )}
                      >
                        {section.icon}
                      </button>
                    </Fragment>
                  ))}
                </nav>
              )}

              <div
                ref={scrollRef}
                onScroll={results ? undefined : syncActive}
                onPointerLeave={() => setHovered(null)}
                className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto pb-1.5 [overflow-anchor:none]"
              >
                {results ? (
                  results.length ? (
                    sectionView({ id: "results", label: "Results", icon: null, emotes: results })
                  ) : (
                    <p className="px-4 py-12 text-center text-[0.8125rem] text-fog">
                      {t("No emotes match “")}
                      {deferredQuery}”
                    </p>
                  )
                ) : catalog.sets.length === 0 ? (
                  <p className="px-4 py-12 text-center text-[0.8125rem] text-fog">{t("Loading emotes…")}</p>
                ) : (
                  sections.map(sectionView)
                )}
              </div>
            </div>

            <div className="flex h-12 shrink-0 items-center gap-2.5 border-t border-seam px-3">
              {hovered ? (
                <>
                  <EmotePicture url={hovered.url} alt="" box={{ width: 32, height: 32 }} className="max-h-8 max-w-8 object-contain" />
                  <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-paper">
                    {hovered.name}
                    {hovered.zeroWidth && <span className="ml-1.5 text-2xs font-medium text-fog">{t("zero-width")}</span>}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 text-2xs font-semibold",
                      hovered.locked ? "bg-amber/15 text-amber" : BADGE[hovered.source],
                    )}
                  >
                    {hovered.locked ? t("Subscribe to unlock") : SOURCE_LABELS[hovered.source]}
                  </span>
                </>
              ) : (
                <>
                  <span className="flex flex-1 items-center gap-1 text-xs text-mist">
                    <Kbd>{t("Ctrl")}</Kbd>
                    <span className="text-fog">+</span>
                    <MouseKey />
                    <span className="px-0.5 text-fog">{t("or")}</span>
                    <MouseKey right />
                    <span className="pl-0.5">{t("to favourite")}</span>
                  </span>
                  <span className="rounded-md bg-raised px-2 py-0.5 text-2xs font-semibold text-mist tabular">
                    {usableCount} {t("emotes")}
                  </span>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const EmoteGrid = memo(function EmoteGrid({
  emotes,
  favoriteKeys,
  onPick,
  onHover,
}: {
  emotes: readonly Emote[];
  favoriteKeys: ReadonlySet<string>;
  onPick: (emote: Emote) => void;
  onHover: (emote: Emote) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,44px)] justify-between gap-0.5 px-2">
      {emotes.map((emote) => (
        <button
          key={emoteKey(emote)}
          type="button"
          onClick={(e) => (e.ctrlKey ? toggleFavorite(emote) : onPick(emote))}
          onContextMenu={(e) => {
            e.preventDefault();
            toggleFavorite(emote);
          }}
          onPointerEnter={() => onHover(emote)}
          onFocus={() => onHover(emote)}
          aria-label={emote.locked ? t("{name} (subscribers only)", { name: emote.name }) : emote.name}
          aria-disabled={emote.locked}
          className={cn(
            "relative flex size-11 items-center justify-center rounded-md transition-[background-color,transform,translate,scale] duration-100",
            emote.locked ? "cursor-not-allowed" : "hover:bg-hover focus-visible:bg-hover active:scale-90",
          )}
        >
          <EmotePicture
            url={emote.url}
            alt=""
            box={{ width: 38, height: 34 }}
            className={cn("pointer-events-none max-h-[34px] max-w-[38px] object-contain", emote.locked && "brightness-50 grayscale")}
          />
          {emote.locked && <Lock animateOnHover animateOnTap className="absolute right-0.5 bottom-0.5 size-3 text-paper" />}
          {!emote.locked && favoriteKeys.has(emoteKey(emote)) && (
            <span className="absolute top-[3px] right-[3px] size-[5px] rounded-full bg-amber" />
          )}
        </button>
      ))}
    </div>
  );
});
