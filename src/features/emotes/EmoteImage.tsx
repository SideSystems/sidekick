import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useSettings } from "@/features/settings/settings";
import { SOURCE_LABELS, type Emote } from "@/kick/emotes";
import { cn } from "@/lib/cn";
import { knownSprite, loadSprite, usesSprites, type SpriteInfo } from "./emoteSprite";
import { animateSprite } from "./spriteClock";
import { useInView } from "./inView";
import { t } from "@/i18n";

/** Set by a window that has its own quality choice (SideChat); null: the main chat's setting applies. */
export const EmoteHighQualityContext = createContext<boolean | null>(null);

/**
 * One emote in a message, or a stack: zero-width emotes drawn over the first
 * one. Carries what the tooltip shows in data attributes, so a single
 * delegated handler serves the whole chat (and emotes from other channels'
 * sets, which aren't in the catalog, still get one).
 */
export const EmoteStack = memo(function EmoteStack({ emotes }: { emotes: readonly Emote[] }) {
  const scoped = useContext(EmoteHighQualityContext);
  if (scoped !== null) return <EmoteStackInner emotes={emotes} high={scoped} />;
  return <EmoteStackFromSettings emotes={emotes} />;
});

function EmoteStackFromSettings({ emotes }: { emotes: readonly Emote[] }) {
  const high = useSettings((s) => s.emoteHighQuality);
  return <EmoteStackInner emotes={emotes} high={high} />;
}

const EmoteStackInner = memo(function EmoteStackInner({ emotes, high }: { emotes: readonly Emote[]; high: boolean }) {
  const [base, ...overlays] = emotes;
  const data = useMemo(() => JSON.stringify(emotes.map((e) => [e.name, e.previewUrl, e.source, e.zeroWidth ? 1 : 0])), [emotes]);
  if (!base) return null;
  const image = (emote: Emote, key?: number) => (
    <EmotePicture
      key={key}
      url={high ? emote.previewUrl || emote.url : emote.url}
      backup={high ? emote.url : emote.previewUrl}
      alt={emote.name}
      className="h-[var(--emote-h,1.75rem)] w-auto max-w-none [grid-area:1/1] place-self-center"
    />
  );
  return (
    <span data-emote={data} className="-my-1 inline-grid align-middle">
      {image(base)}
      {overlays.map((emote, i) => image(emote, i))}
    </span>
  );
});

interface PictureProps {
  url: string;
  /** Another size to try once if `url` fails. */
  backup?: string;
  alt: string;
  /** Sizing: give it a height (the width follows the picture), or a `box` and `max-h`/`max-w` classes to match. */
  className: string;
  /** Fits the picture inside this many px, keeping its shape. */
  box?: { width: number; height: number };
}

/** An emote's picture. On Linux an animated one is drawn from a sprite instead of an `<img>` (see emoteSprite.ts). */
export function EmotePicture(props: PictureProps) {
  return usesSprites ? <SpritePicture {...props} /> : <PlainPicture {...props} />;
}

function PlainPicture({ url, backup, alt, className }: PictureProps) {
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={(e) => {
        // One size failed to load: try the other once instead of leaving a broken image.
        if (backup && e.currentTarget.dataset.retried !== "1" && !e.currentTarget.src.endsWith(backup)) {
          e.currentTarget.dataset.retried = "1";
          e.currentTarget.src = backup;
        }
      }}
      className={className}
    />
  );
}

/** What the app knows of the picture at `url`: undefined until it answers. Asks only once `wanted`. */
function useSprite(url: string, wanted: boolean): SpriteInfo | null | undefined {
  const [answer, setAnswer] = useState(() => ({ url, info: knownSprite(url) }));
  const info = answer.url === url ? answer.info : knownSprite(url);
  useEffect(() => {
    if (info !== undefined || !wanted) return;
    let alive = true;
    void loadSprite(url).then((next) => alive && setAnswer({ url, info: next }));
    return () => {
      alive = false;
    };
  }, [url, info, wanted]);
  return info;
}

function SpritePicture({ url, backup, alt, className, box }: PictureProps) {
  const [current, setCurrent] = useState(url);
  const placeholder = useRef<HTMLSpanElement>(null);
  // Like `loading="lazy"`: a picker full of emotes asks only for those in view.
  const seen = useInView(placeholder, false);
  const info = useSprite(current, seen);
  useEffect(() => {
    // The app couldn't read this size: try the other once.
    if (info === null && backup && current !== backup) setCurrent(backup);
  }, [info, backup, current]);
  if (info === undefined) {
    const side = box && Math.min(box.width, box.height);
    return (
      <span
        ref={placeholder}
        aria-label={alt}
        role="img"
        className={cn(className, "inline-block aspect-square")}
        style={side ? { width: side, height: side } : undefined}
      />
    );
  }
  if (info === null || info.kind === "static") return <PlainPicture url={current} alt={alt} className={className} />;
  return <AnimatedSprite info={info} alt={alt} className={className} box={box} />;
}

/** The sprite frame's size scaled to fit the box (never up), in px. */
function fitted(frame: { width: number; height: number }, box: { width: number; height: number }) {
  const scale = Math.min(1, box.width / frame.width, box.height / frame.height);
  return { width: frame.width * scale, height: frame.height * scale };
}

function AnimatedSprite({
  info,
  alt,
  className,
  box,
}: {
  info: Extract<SpriteInfo, { kind: "animated" }>;
  alt: string;
  className: string;
  box?: PictureProps["box"];
}) {
  const inner = useRef<HTMLSpanElement>(null);
  const rows = Math.ceil(info.durations.length / info.columns);

  useEffect(() => {
    const element = inner.current;
    if (!element) return;
    // spriteClock.ts manages off-screen pausing with a single shared IntersectionObserver.
    return animateSprite(element, info);
  }, [info]);

  return (
    <span
      role="img"
      aria-label={alt}
      className={cn(className, "relative inline-block overflow-hidden")}
      style={box ? fitted(info, box) : { aspectRatio: `${info.width} / ${info.height}` }}
    >
      <span
        ref={inner}
        className="absolute top-0 left-0 block"
        style={{
          width: `${info.columns * 100}%`,
          height: `${rows * 100}%`,
          backgroundImage: `url("${info.sprite}")`,
          backgroundSize: "100% 100%",
        }}
      />
    </span>
  );
}

/** The names of the emote (or stack) under a click, if it landed on one. */
export function emoteNamesAt(target: EventTarget | null): string[] {
  const element = target instanceof Element ? target.closest<HTMLElement>("[data-emote]") : null;
  return element ? readEmotes(element.dataset.emote).map((e) => e.name) : [];
}

interface TooltipState {
  emotes: TooltipEmote[];
  left: number;
  top: number;
}

type TooltipEmote = Pick<Emote, "name" | "previewUrl" | "source" | "zeroWidth">;

const SOURCES = new Set(Object.keys(SOURCE_LABELS));

function readEmotes(data: string | undefined): TooltipEmote[] {
  try {
    const parsed: unknown = JSON.parse(data ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item: unknown) => {
      if (!Array.isArray(item)) return [];
      const [name, previewUrl, source, zeroWidth] = item as unknown[];
      if (typeof name !== "string" || typeof previewUrl !== "string" || typeof source !== "string" || !SOURCES.has(source)) return [];
      return [{ name, previewUrl, source: source as Emote["source"], zeroWidth: zeroWidth === 1 }];
    });
  } catch {
    return [];
  }
}

/**
 * Large preview with name and source above a hovered emote. Returns the
 * mouse handlers for the container and the tooltip element to render.
 */
export function useEmoteTooltip() {
  const [state, setState] = useState<TooltipState | null>(null);

  const onMouseOver = (event: MouseEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-emote]");
    if (!target) {
      if (state) setState(null);
      return;
    }
    const emotes = readEmotes(target.dataset.emote);
    if (emotes.length === 0) return;
    const rect = target.getBoundingClientRect();
    setState({ emotes, left: rect.left + rect.width / 2, top: rect.top });
  };

  const tooltip =
    state &&
    createPortal(
      <div
        role="tooltip"
        className="pointer-events-none fixed z-50 flex max-w-60 -translate-x-1/2 -translate-y-full flex-col items-center gap-2 rounded-xl border border-seam-strong bg-graphite px-3 pt-3 pb-2.5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
        style={{ left: Math.min(window.innerWidth - 130, Math.max(130, state.left)), top: state.top - 8 }}
      >
        <span className="inline-grid">
          {state.emotes.map((emote, i) => (
            <EmotePicture
              key={i}
              url={emote.previewUrl}
              alt=""
              className="h-16 w-auto max-w-56 object-contain [grid-area:1/1] place-self-center"
            />
          ))}
        </span>
        <span className="max-w-full truncate text-xs font-semibold text-paper">{state.emotes.map((e) => e.name).join(" + ")}</span>
        <span className="flex flex-wrap justify-center gap-1">
          {[...new Set(state.emotes.map((e) => SOURCE_LABELS[e.source]))].map((label) => (
            <span key={label} className={cn("rounded-full bg-raised px-1.5 py-px text-[0.625rem] font-medium text-mist")}>
              {t(label)}
            </span>
          ))}
          {state.emotes.some((e) => e.zeroWidth) && (
            <span className="rounded-full bg-raised px-1.5 py-px text-[0.625rem] font-medium text-mist">{t("Zero-width")}</span>
          )}
        </span>
      </div>,
      document.body,
    );

  return { onMouseOver, onMouseLeave: () => setState(null), tooltip };
}
