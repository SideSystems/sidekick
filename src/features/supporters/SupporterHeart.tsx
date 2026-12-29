import type { ReactElement } from "react";
import { t } from "@/i18n";
import { PALETTES, type PaletteId, type Tier } from "./looks";
import type { Supporter } from "./supporters";

const PAST = "#7f8598";
const WHITE = "#f5f5f7";
const GOLD = "#ffc83d";

// Two bands folded over each other, like the SideKick mark.
export const LEFT = "M7.3 8.7L12 14.7";
export const RIGHT = "M16.7 8.7L12 14.7";
export const BAND = 8.6;
/** Where the two bands meet. */
export const HEART_TIP = "12 14.7";
const SMALL_WING = "M16.8 13.8C19.8 13.4 23 10.8 23.4 5.4C21.2 7.2 19 7.6 16.8 7.8Z";
const LARGE_WING =
  "M15.5 15.8C17.6 16.2 19.4 15.6 20.6 14.2L19.9 13.8C21.7 13.2 22.9 11.8 23.2 10L22.2 9.9C23.5 8 23.9 5.4 23.5 2.6C21.2 5.2 18.6 6.2 15.5 6.6Z";

const line = (d: string, color: string, width: number) => `<path d="${d}" stroke="${color}" stroke-width="${width}"/>`;

/** Shows `drawing` except where `hole` (drawn in black) lies, so the gaps let any background through. */
const cut = (id: string, drawing: string, hole: string) =>
  `<mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect x="-4" y="-4" width="32" height="32" fill="#fff"/>${hole}</mask><g mask="url(#${id})">${drawing}</g>`;

function draw(tier: Tier, a: string, b: string): string {
  const bands = cut("fold", line(LEFT, a, BAND), line(RIGHT, "#000", BAND + 2.2)) + line(RIGHT, b, BAND);
  if (tier === 0) return cut("hollow", bands, line("M7.3 8.7L12 14.7L16.7 8.7", "#000", 2.8));
  if (tier === 1) return bands;
  const k = tier === 2 ? 0.68 : 0.72;
  const small = (s: string) => `<g transform="translate(${12 - 12 * k} ${12.6 - 12 * k}) scale(${k})">${s}</g>`;
  const wing = `<path d="${tier === 2 ? SMALL_WING : LARGE_WING}" fill="${tier === 4 ? GOLD : WHITE}"/>`;
  const wings = `${wing}<g transform="translate(24 0) scale(-1 1)">${wing}</g>`;
  return cut("wings", wings, small(line(LEFT, "#000", 11) + line(RIGHT, "#000", 11))) + small(bands);
}

const urls = new Map<string, string>();

/** A picture and not inline SVG: the cut-outs in hundreds of inline hearts made scrolling a full chat stutter. */
export function heartUrl(tier: Tier, palette: PaletteId, past: boolean): string {
  const key = past ? "past" : `${tier} ${palette}`;
  let url = urls.get(key);
  if (!url) {
    const { a, b } = past ? { a: PAST, b: PAST } : PALETTES[palette];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">${draw(past ? 0 : tier, a, b)}</svg>`;
    url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    urls.set(key, url);
  }
  return url;
}

/** The supporter heart in the person's own colours. The wings stay white or gold, so the time supported always reads. */
export function SupporterHeart(props: { tier: Tier; palette: PaletteId; past?: boolean; className?: string }): ReactElement {
  return <img src={heartUrl(props.tier, props.palette, props.past ?? false)} alt="" draggable={false} className={props.className} />;
}

/** The heart among the badges before a name in chat; null for somebody who turned it off. */
export function ChatHeart({
  supporter: { tier, past, look },
}: {
  supporter: Pick<Supporter, "tier" | "past" | "look">;
}): ReactElement | null {
  if (!look.heart) return null;
  const title = past ? t("Supported SideKick") : t("Supports SideKick");
  return (
    <img
      src={heartUrl(tier, look.palette, past)}
      alt={title}
      title={title}
      width={16}
      height={16}
      draggable={false}
      data-badge
      className="mr-1 inline-block size-4 align-[-3px]"
    />
  );
}
