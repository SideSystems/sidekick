import { useId, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { getLanguage, t, tn } from "@/i18n";
import { cn } from "@/lib/cn";
import { ART, LOOPS, type ArtPart } from "./art";
import { cropOf, lookNameCss, PALETTES, type Crop, type Look } from "./looks";
import { SimpleBackground, SimpleOrnament } from "./simpleArt";
import { useBackgroundFile } from "./ownBackground";
import type { Supporter } from "./supporters";

const picture = (set: string, part: ArtPart) => (ART[set]?.includes(part) ? `/looks/${set}-${part}.svg` : null);

/** The frame is drawn for a 380 px wide card and reaches over its edges. The top and bottom keep their size; only the sides grow with the card. */
function FrameArt({ src, behind = false }: { src: string | null; behind?: boolean }) {
  if (!src) return null;
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute -inset-x-[70px] -top-[94px] -bottom-[66px]", behind ? "-z-10" : "z-10")}
      style={{ borderStyle: "solid", borderColor: "transparent", borderWidth: "235px 0 195px", borderImage: `url(${src}) 235 0 195 fill` }}
    />
  );
}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The moving background; a loop that cannot play leaves its still picture. */
function Loop({ src, poster, controls, style }: { src: string; poster?: string; controls?: boolean; style?: CSSProperties }) {
  return (
    <video
      src={src}
      poster={poster}
      controls={controls}
      muted
      loop
      playsInline
      autoPlay={!still()}
      preload="auto"
      disablePictureInPicture
      style={style}
      className="absolute inset-0 size-full object-cover"
    />
  );
}

/** Enlarging around the same point the picture is placed by keeps it over the whole card. */
function cropCss({ x, y, zoom }: Crop): CSSProperties {
  const at = `${x * 100}% ${y * 100}%`;
  return { objectPosition: at, transformOrigin: at, transform: `scale(${zoom})` };
}

/** A background somebody uploaded: the part in `crop`, or all of it. `waiting`: it may not be approved yet, so the server has to know who asks. */
export function OwnBackground({
  id,
  waiting = false,
  controls,
  crop,
}: {
  id: string;
  waiting?: boolean;
  controls?: boolean;
  crop?: Crop;
}): ReactElement | null {
  const src = useBackgroundFile(id, waiting);
  if (!src) return null;
  const style: CSSProperties = crop ? cropCss(crop) : { objectFit: "contain" };
  return id.endsWith(".jpg") ? (
    <img src={src} alt="" draggable={false} style={style} className="absolute inset-0 size-full object-cover" />
  ) : (
    <Loop src={src} controls={controls} style={style} />
  );
}

/** How a picture or video in the background fades out under the text. */
export const FADE = "linear-gradient(#000 38%, #0006 58%, #0000)";

/** What fills the top of the card and fades out under the text. */
export function CardBackground({ look, own, waiting }: { look: Look; own: string | null; waiting?: boolean }): ReactElement | null {
  const id = useId();
  if (look.background === "none") return null;
  const { a, b } = PALETTES[look.palette];
  const file = LOOPS[look.background];
  const uploaded = look.background === "own" ? own : null;
  const fade = file || uploaded ? FADE : "linear-gradient(200deg, #000 25%, #0007 44%, #0000 61%)";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[290px]">
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(110% 100% at 100% 0, color-mix(in srgb, ${b} 26%, transparent), transparent 65%), radial-gradient(90% 90% at 30% 0, color-mix(in srgb, ${a} 34%, transparent), transparent 70%)`,
        }}
      />
      <div className="absolute inset-0" style={{ maskImage: fade, WebkitMaskImage: fade }}>
        {uploaded ? (
          <OwnBackground key={uploaded} id={uploaded} waiting={waiting} crop={cropOf(look, uploaded)} />
        ) : file ? (
          <Loop key={file} src={`/looks/${file}.mp4`} poster={`/looks/${file}.webp`} />
        ) : (
          <SimpleBackground kind={look.background === "own" ? "gradient" : look.background} palette={look.palette} id={id} />
        )}
      </div>
    </div>
  );
}

/** Card, background and frame of someone who supports SideKick now. `children` scroll inside it as in any other card. */
export function SupporterCard({
  supporter: { look, ownBackground },
  mine,
  children,
}: {
  supporter: Pick<Supporter, "look" | "ownBackground">;
  /** The person's own preview, which shows a background that still waits. */
  mine?: boolean;
  children: ReactNode;
}): ReactElement {
  const { a, b } = PALETTES[look.palette];
  const framed = look.frame in ART;
  const panel: CSSProperties = framed
    ? { background: "var(--color-graphite)" }
    : {
        border: "1px solid transparent",
        background: `linear-gradient(var(--color-graphite), var(--color-graphite)) padding-box, linear-gradient(135deg, ${a}, var(--color-seam-strong) 40%, var(--color-seam-strong) 60%, ${b}) border-box`,
      };
  return (
    <>
      <FrameArt src={picture(look.frame, "frame-back")} behind />
      <div
        className="group/card relative flex min-h-[286px] flex-1 flex-col overflow-hidden rounded-[18px] shadow-[var(--shadow-pop)]"
        style={panel}
      >
        <CardBackground look={look} own={ownBackground} waiting={mine} />
        <div className={cn("relative flex min-h-0 flex-1 flex-col", framed && "pb-2")}>{children}</div>
        {look.sheen && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(115deg,transparent_42%,#ffffff1f_47%,#ffffff40_50%,#ffffff1f_53%,transparent_58%)] transition-transform duration-900 ease-out group-hover/card:translate-x-full motion-reduce:hidden"
          />
        )}
      </div>
      <FrameArt src={picture(look.frame, "frame")} />
    </>
  );
}

/** The avatar (72 px) with what the supporter put around it. */
export function SupporterAvatar({
  supporter,
  children,
}: {
  supporter: Pick<Supporter, "look" | "tier">;
  children: ReactNode;
}): ReactElement {
  const id = useId();
  const { ornament, palette } = supporter.look;
  const back = picture(ornament, "ornament-back");
  const front = picture(ornament, "ornament");
  const drawn = "pointer-events-none absolute -inset-[54px] size-[180px] max-w-none";
  return (
    <span className="relative block size-[72px]">
      {back && <img src={back} alt="" draggable={false} className={drawn} />}
      <span className="relative block">{children}</span>
      {front && <img src={front} alt="" draggable={false} className={drawn} />}
      <span className="pointer-events-none absolute -inset-[33px]">
        <SimpleOrnament kind={ornament} palette={palette} tier={supporter.tier} id={id} />
      </span>
    </span>
  );
}

const ANIMALS = new Set(["blackcat", "tiger", "leopard", "tabby", "fox", "husky", "panda"]);
const INK = ["1.5px 0", "-1.5px 0", "0 1.5px", "0 -1.5px"].map((offset) => `drop-shadow(${offset} 0 #0d0b0d)`).join(" ");

/** The name as the card shows it: with the glow, and the animal paints outlined in ink. */
export function cardNameCss(look: Look): CSSProperties | null {
  const css = lookNameCss(look, true);
  return css && !look.flag && ANIMALS.has(look.name) ? { ...css, filter: INK } : css;
}

/** "March 2026"; in Czech the form that follows "od": "března 2026". */
export function sinceMonth(since: string): string {
  const parts = new Intl.DateTimeFormat(getLanguage(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).formatToParts(
    new Date(since),
  );
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("month")} ${part("year")}`;
}

const STEPS = [0, 90, 180, 365, 730];

/** How full each of the five steps of supported time is, 0 to 1. The last one has no end, so it is full once reached. */
export function stepsDone(days: number): number[] {
  return STEPS.map((from, i) => {
    const to = STEPS[i + 1];
    return to === undefined ? Number(days >= from) : Math.max(0, Math.min(1, (days - from) / (to - from)));
  });
}

/** Since when, and what else the supporter shows: the time supported and their number. */
export function SupporterFacts({ supporter }: { supporter: Supporter }): ReactElement {
  const { a, b } = PALETTES[supporter.look.palette];
  return (
    <div className="px-4 pt-2 text-xs text-mist">
      <p className="flex items-baseline justify-between gap-3">
        <span>{t("Supports SideKick since {month}", { month: sinceMonth(supporter.since) })}</span>
        {supporter.number !== null && (
          <span className="shrink-0 font-mono text-2xs tabular">
            {t("No. {number}", { number: String(supporter.number).padStart(4, "0") })}
          </span>
        )}
      </p>
      {supporter.days !== null && (
        <div className="mt-2 flex items-center gap-3">
          <span aria-hidden className="flex flex-1 gap-1">
            {stepsDone(supporter.days).map((done, i) => (
              <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full"
                  style={{ width: `${done * 100}%`, background: `color-mix(in oklab, ${a} ${100 - i * 25}%, ${b})` }}
                />
              </span>
            ))}
          </span>
          <span className="tabular">{tn(supporter.days, "{count} day", "{count} days")}</span>
        </div>
      )}
    </div>
  );
}
