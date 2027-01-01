import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MouseLeft, MouseRight } from "lucide-react";
import { TitleMarquee } from "@/components/TitleMarquee";
import { cn } from "@/lib/cn";
import { LivePreview } from "@/features/home/LivePreview";
import { EmoteText } from "@/features/emotes/EmoteText";
import { useLiveChat } from "@/features/chat/liveChat";
import { t } from "@/i18n";

type Side = "top" | "bottom" | "left" | "right";

interface Tip {
  /** One per hover: a text that changes under the pointer stays in the same bubble. */
  id: number;
  text: string;
  anchor: DOMRect;
  side: Side;
  /** Draw emotes in the first paragraph (a message preview), from the open chat's emotes. */
  emotes: boolean;
  /** The last line is a title that may be long: wider bubble, and the line scrolls when it does not fit. */
  marquee: boolean;
  /** A picture above the text (`data-tip-image`), for a marquee tip. */
  image: string | null;
  /** A channel whose live stream plays, muted, over the picture (`data-tip-preview`). */
  preview: string | null;
}

const SHOW_DELAY_MS = 350;
/** Moving between controls within this long shows the next tip at once. */
const WARM_MS = 400;
const GAP = 8;
const EDGE = 8;

/**
 * Kick-style tooltips for the whole app. Every `title` attribute becomes a
 * `data-tip` (so the native tooltip never shows) and is drawn as a bubble
 * with an arrow. `data-tip-side` picks the side (default top; it flips when
 * there's no room). `data-tip-emotes` draws the first paragraph with its
 * emotes, as chat would. Mounted once in the shell.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    // Convert `title` -> `data-tip` lazily on pointer hover instead of watching the entire document
    // with a MutationObserver (which otherwise scans every inserted chat message row).
    const convert = (el: Element) => {
      const title = el.getAttribute("title");
      if (title === null || el.closest("svg")) return;
      el.removeAttribute("title");
      if (!title) return;
      el.setAttribute("data-tip", title);
      // Keep an accessible name for icon-only controls.
      if (!el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", title);
    };

    let current: Element | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hiddenAt = 0;
    let id = 0;
    let shown = false;
    // A control whose text changes while the pointer is on it (a volume under the wheel): React writes the new one to `title`.
    const changes = new MutationObserver(() => {
      if (!current) return;
      convert(current);
      if (shown) show(current);
    });

    const hide = () => {
      clearTimeout(timer);
      if (current) hiddenAt = performance.now();
      current = null;
      shown = false;
      changes.disconnect();
      setTip(null);
    };
    const show = (el: Element) => {
      const text = el.getAttribute("data-tip");
      if (!text || !el.isConnected) return;
      shown = true;
      setTip({
        id,
        text,
        anchor: el.getBoundingClientRect(),
        side: (el.getAttribute("data-tip-side") as Side | null) ?? "top",
        emotes: el.hasAttribute("data-tip-emotes"),
        marquee: el.hasAttribute("data-tip-marquee"),
        image: el.getAttribute("data-tip-image"),
        preview: el.getAttribute("data-tip-preview"),
      });
    };

    /** What the button went down on, and whether the pointer came over something else before it was let go. */
    let pressed: Element | null = null;
    let passed = false;

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      // Nor during a drag: what is dragged moves away from under its tip.
      if (event.buttons !== 0) passed = true;
      else enter(event.target as Element | null);
    };
    const enter = (target: Element | null) => {
      // Convert any hovered element (or ancestor) carrying a native `title` before the browser shows its native tooltip.
      let node = target;
      let el: Element | null = null;
      while (node) {
        if (node.hasAttribute("title") && !node.closest("svg")) convert(node);
        if (!el && node.hasAttribute("data-tip")) el = node;
        node = node.parentElement;
      }
      if (el === current) return;
      if (!el) {
        hide();
        return;
      }
      const warm = current !== null || performance.now() - hiddenAt < WARM_MS;
      clearTimeout(timer);
      current = el;
      id++;
      shown = false;
      changes.disconnect();
      changes.observe(el, { attributeFilter: ["title", "data-tip"] });
      setTip(null);
      if (warm) show(el);
      else timer = setTimeout(() => current === el && el.matches(":hover") && show(el), SHOW_DELAY_MS);
    };
    const onOut = (event: PointerEvent) => {
      if (current && !(event.relatedTarget instanceof Node && current.contains(event.relatedTarget))) hide();
    };
    const dismiss = () => {
      clearTimeout(timer);
      current = null;
      shown = false;
      changes.disconnect();
      hiddenAt = 0;
      setTip(null);
    };
    const onDown = (event: PointerEvent) => {
      dismiss();
      passed = false;
      pressed = (event.target as Element).closest("[data-tip], [title]");
    };
    // No event follows for what the pointer came over during the press; the control that was pressed itself stays without its tip.
    const onUp = (event: PointerEvent) => {
      if (!passed || event.buttons !== 0) return;
      passed = false;
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (target && !pressed?.contains(target)) enter(target);
    };
    // Only a scroll that moves the hovered control closes its tip: chat
    // scrolling itself as messages arrive leaves tips elsewhere alone.
    const onScroll = (event: Event) => {
      const scroller = event.target === document ? document.documentElement : event.target;
      if (current && scroller instanceof Node && scroller.contains(current)) dismiss();
    };

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("keydown", dismiss, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", dismiss);
    return () => {
      clearTimeout(timer);
      changes.disconnect();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("keydown", dismiss, true);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", dismiss);
    };
  }, []);

  if (!tip) return null;
  // In fullscreen only the fullscreen element's subtree is visible.
  return createPortal(<Bubble key={tip.id} tip={tip} />, document.fullscreenElement ?? document.body);
}

const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

function place(side: Side, a: DOMRect, w: number, h: number) {
  switch (side) {
    case "top":
      return { x: a.left + a.width / 2 - w / 2, y: a.top - GAP - h };
    case "bottom":
      return { x: a.left + a.width / 2 - w / 2, y: a.bottom + GAP };
    case "left":
      return { x: a.left - GAP - w, y: a.top + a.height / 2 - h / 2 };
    case "right":
      return { x: a.right + GAP, y: a.top + a.height / 2 - h / 2 };
  }
}

function fits(side: Side, a: DOMRect, w: number, h: number): boolean {
  if (side === "top") return a.top - GAP - h >= EDGE;
  if (side === "bottom") return a.bottom + GAP + h <= window.innerHeight - EDGE;
  if (side === "left") return a.left - GAP - w >= EDGE;
  return a.right + GAP + w <= window.innerWidth - EDGE;
}

function Bubble({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ x: number; y: number; side: Side; arrow: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      const a = tip.anchor;
      const side = fits(tip.side, a, w, h) || !fits(OPPOSITE[tip.side], a, w, h) ? tip.side : OPPOSITE[tip.side];
      const raw = place(side, a, w, h);
      const x = Math.min(Math.max(EDGE, raw.x), window.innerWidth - EDGE - w);
      const y = Math.min(Math.max(EDGE, raw.y), window.innerHeight - EDGE - h);
      // The arrow points at the anchor's centre even when the bubble is pushed in from an edge.
      const arrow =
        side === "top" || side === "bottom"
          ? Math.min(Math.max(10, a.left + a.width / 2 - x), w - 10)
          : Math.min(Math.max(8, a.top + a.height / 2 - y), h - 8);
      setLayout({ x, y, side, arrow });
    };
    measure();
    // Emote images load after the bubble opens and change its size.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tip]);

  const side = layout?.side ?? tip.side;
  const vertical = side === "top" || side === "bottom";
  return (
    <div
      ref={ref}
      role="tooltip"
      data-side={side}
      style={{
        left: layout?.x ?? 0,
        top: layout?.y ?? 0,
        visibility: layout ? "visible" : "hidden",
        transformOrigin: vertical
          ? t("{v1}px {v2}", { v1: layout?.arrow ?? 0, v2: side === "top" ? "100%" : "0" })
          : `${side === "left" ? "100%" : "0"} ${layout?.arrow ?? 0}px`,
      }}
      className={`tip pointer-events-none fixed z-[100] w-max ${tip.marquee ? "max-w-[340px]" : "max-w-[260px]"} rounded-lg ${tip.marquee ? "bg-graphite text-paper" : "bg-paper text-ink"} px-2.5 py-1.5 text-xs leading-snug font-semibold whitespace-pre-line [overflow-wrap:anywhere] shadow-[0_4px_16px_rgb(0_0_0/0.4)]`}
    >
      {tip.marquee ? (
        <TipWithTitle text={tip.text} image={tip.image} preview={tip.preview} />
      ) : tip.emotes ? (
        <TipWithEmotes text={tip.text} />
      ) : (
        <TipText text={tip.text} />
      )}
      <span
        aria-hidden
        className="absolute size-[9px] rotate-45 rounded-[1.5px] bg-inherit"
        style={
          vertical
            ? { left: layout?.arrow ?? 0, marginLeft: -4.5, [side === "top" ? "bottom" : "top"]: -4 }
            : { top: layout?.arrow ?? 0, marginTop: -4.5, [side === "left" ? "right" : "left"]: -4 }
        }
      />
    </div>
  );
}

const KEYS = new Set(["Ctrl", "Shift", "Alt", "Esc", "Enter", "Tab", "Space"]);
const MOUSE = /^(?:(right)-|(double)-)?click$/i;
/**
 * A shortcut: modifier keys then keys or a mouse word joined by "+" ("Ctrl+click",
 * "Alt+C", "Esc"), or a bare click that starts an instruction ("Click to send").
 */
const SHORTCUT =
  /\b(?:Ctrl|Shift|Alt|Esc|Enter|Tab|Space)\b(?:\+(?:Ctrl|Shift|Alt|Esc|Enter|Tab|Space|[A-Z0-9](?![A-Za-z0-9])|[a-z][a-z-]*))*|(?<![\w-])(?:[Rr]ight-|[Dd]ouble-)?[Cc]lick(?= to\b)/g;

/** A line that is nothing but a shortcut. */
const ONLY_SHORTCUT = new RegExp(`^(?:${SHORTCUT.source})$`);

function Keycap({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <kbd
      aria-label={label}
      className="mx-px inline-flex h-[18px] min-w-[18px] items-center justify-center gap-0.5 rounded-[4px] border border-ink/15 bg-ink/[0.06] px-1 align-middle font-sans text-[0.6875rem] leading-none font-bold text-ink shadow-[inset_0_-1.5px_0_rgb(0_0_0/0.16)]"
    >
      {children}
    </kbd>
  );
}

/** A mouse button as a key: left or right click, "2×" for a double click. */
function MouseKey({ word }: { word: string }) {
  const [, right, double] = MOUSE.exec(word) ?? [];
  const Icon = right ? MouseRight : MouseLeft;
  return (
    <Keycap label={word}>
      <Icon className="size-3" strokeWidth={2.25} />
      {double && <span className="text-[0.625rem]">2×</span>}
    </Keycap>
  );
}

/** The usual text, then its last line as a title that scrolls when it is too long for the bubble. */
function TipWithTitle({ text, image, preview }: { text: string; image: string | null; preview: string | null }) {
  const [name, ...rest] = text.split("\n");
  const title = rest.pop();
  if (title === undefined) return <TipText text={text} />;
  return (
    <span className={cn("block", image ? "w-[260px]" : "min-w-[200px]")}>
      {image && (
        // The picture is there at once; the live stream fades in over it as soon as it plays.
        <span className="relative mb-1.5 block aspect-video w-full overflow-hidden rounded-md bg-black/40">
          <img src={image} alt="" draggable={false} className="size-full object-cover" />
          {preview && <LivePreview slug={preview} />}
        </span>
      )}
      <span className="block text-[0.8125rem] font-bold">{name}</span>
      {rest.map((line) => (
        <span key={line} className="block text-[0.6875rem] font-semibold text-mist">
          {line}
        </span>
      ))}
      <span className="mt-1.5 block border-t border-seam pt-1.5 text-xs font-medium">
        <TitleMarquee auto>{t(title)}</TitleMarquee>
      </span>
    </span>
  );
}

/** A message preview (first paragraph) with its emotes, then the usual text. */
function TipWithEmotes({ text }: { text: string }) {
  const catalog = useLiveChat((s) => s.catalog);
  const split = text.indexOf("\n\n");
  const head = split < 0 ? text : text.slice(0, split);
  const rest = split < 0 ? null : text.slice(split);
  return (
    <>
      <span className="font-medium">{catalog ? <EmoteText text={head} catalog={catalog} /> : head}</span>
      {rest && <TipText text={rest} />}
    </>
  );
}

/** Tooltip text with its shortcuts drawn as keys: "Ctrl+click" becomes [Ctrl] + [mouse]. */
function TipText({ text }: { text: string }) {
  // A name and, on its own line below, the shortcut for it ("Reply" then "Shift+click"): one row, "Reply (Shift + click)".
  const named = /^([^\n]+)\n([^\n]+)$/.exec(text);
  if (named && ONLY_SHORTCUT.test(named[2] as string)) {
    return (
      <span className="flex items-center gap-1.5">
        <span>{named[1]}</span>
        <span className="flex items-center">
          <span className="mr-1 text-ink/50">(</span>
          <TipText text={named[2] as string} />
          <span className="ml-1 text-ink/50">)</span>
        </span>
      </span>
    );
  }
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(SHORTCUT)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    match[0].split("+").forEach((part, i) => {
      const key = `${match.index}:${i}`;
      if (i > 0)
        out.push(
          <span key={`${key}+`} className="mx-0.5 text-ink/50">
            +
          </span>,
        );
      if (MOUSE.test(part)) out.push(<MouseKey key={key} word={part} />);
      else out.push(KEYS.has(part) || part.length === 1 ? <Keycap key={key}>{part}</Keycap> : part);
    });
    last = match.index + match[0].length;
  }
  if (out.length === 0) return <>{t(text)}</>;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
