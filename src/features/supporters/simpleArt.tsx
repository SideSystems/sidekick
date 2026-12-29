import type { ReactElement } from "react";
import { PALETTES, type PaletteId, type Tier } from "./looks";

const WHITE = "#f5f5f7";
const GOLD = "#ffc83d";
const f = (n: number) => n.toFixed(2);

/** A point on a circle around the avatar, 0° to the right, counted against the clock. */
const at = (radius: number, degrees: number): [string, string] => {
  const angle = (degrees * Math.PI) / 180;
  return [f(60 + radius * Math.cos(angle)), f(60 - radius * Math.sin(angle))];
};
const point = (radius: number, degrees: number) => at(radius, degrees).join(" ");
const arc = (radius: number, from: number, to: number) =>
  `M${point(radius, from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 0 ${point(radius, to)}`;

const FEATHERS = [0, 1, 2, 3, 4]
  .map((i) => {
    const angle = 42 - i * 20;
    const length = 31 - i * 4.5;
    return `M${point(49.5, angle - 8.5)}L${point(49.5, angle + 8.5)}Q${point(49.5 + length * 0.45, angle + 9)} ${point(49.5 + length, angle + 24)}Q${point(49.5 + length * 0.7, angle - 3)} ${point(49.5, angle - 8.5)}Z`;
  })
  .join("");

const TICKS = Array.from({ length: 60 }, (_, i) => `M${point(46, 90 - i * 6)}L${point(i % 5 ? 50 : 53, 90 - i * 6)}`);

/** Rings around an avatar that fills the middle 84 of 160 units. `id` is unique on the page. */
export function SimpleOrnament(p: { kind: string; palette: PaletteId; tier: Tier; id: string }): ReactElement | null {
  const { a, b } = PALETTES[p.palette];
  const drawing = (() => {
    switch (p.kind) {
      case "ring":
        return (
          <>
            <path d={arc(47, 97, 263)} stroke={a} strokeWidth="3" />
            <path d={arc(47, -83, 83)} stroke={b} strokeWidth="3" />
            <circle cx="60" cy="60" r="51.5" stroke="#fff" strokeOpacity=".16" />
          </>
        );
      case "dial": {
        const lit = (p.tier + 1) * 12;
        return (
          <>
            <path d={TICKS.slice(lit).join("")} stroke="#fff" strokeOpacity=".18" strokeWidth="1.2" />
            <path d={TICKS.slice(0, Math.min(lit, 30)).join("")} stroke={b} strokeWidth="1.8" />
            <path d={TICKS.slice(30, Math.max(lit, 30)).join("")} stroke={a} strokeWidth="1.8" />
          </>
        );
      }
      case "folded":
        return (
          <g strokeWidth="4.5" strokeLinecap="round">
            <path d={arc(45.5, 96, 284)} stroke={a} />
            <path d={arc(52, -84, 104)} stroke={b} />
          </g>
        );
      case "wings": {
        const color = p.tier === 4 ? GOLD : WHITE;
        return (
          <>
            <path d={FEATHERS} fill={color} />
            <path d={FEATHERS} fill={color} transform="translate(120 0) scale(-1 1)" />
            <path d={arc(45.5, 92, 268)} stroke={a} strokeWidth="2.5" />
            <path d={arc(45.5, -88, 88)} stroke={b} strokeWidth="2.5" />
          </>
        );
      }
      case "orbits": {
        const [ax, ay] = at(59, 24);
        const [bx, by] = at(59, 204);
        return (
          <>
            <mask id={`${p.id}-hide`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="160">
              <rect x="-20" y="-20" width="160" height="160" fill="#fff" />
              <circle cx="60" cy="60" r="43" fill="#000" />
            </mask>
            <g mask={`url(#${p.id}-hide)`} strokeWidth="1.6">
              <ellipse cx="60" cy="60" rx="62" ry="50" transform="rotate(-28 60 60)" stroke={a} />
              <ellipse cx="60" cy="60" rx="62" ry="50" transform="rotate(28 60 60)" stroke={b} />
              <circle cx="60" cy="60" r="55" stroke="#ffffff33" strokeWidth="1" />
            </g>
            <circle cx={ax} cy={ay} r="3.6" fill={a} />
            <circle cx={bx} cy={by} r="2.6" fill={b} />
          </>
        );
      }
      default:
        return null;
    }
  })();
  if (!drawing) return null;
  return (
    <svg viewBox="-20 -20 160 160" fill="none" aria-hidden className="block size-full">
      {drawing}
    </svg>
  );
}

const loop = (points: number, xy: (angle: number) => [number, number]) =>
  Array.from({ length: points + 1 }, (_, i) => {
    const [x, y] = xy((i / points) * Math.PI * 2);
    return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join("") + "Z";

/** Contour lines of a hill; every fifth is thicker, as on a map. */
const contours = () =>
  Array.from({ length: 23 }, (_, k) => {
    const i = k + 1;
    const d = loop(120, (q) => {
      const r =
        i * 15 * (1 + 0.17 * Math.sin(2 * q + 0.6 + i * 0.11) + 0.09 * Math.sin(3 * q + 2 - i * 0.16) + 0.04 * Math.sin(5 * q + i * 0.3));
      return [286 + r * 1.25 * Math.cos(q), 70 + r * 0.9 * Math.sin(q)];
    });
    return <path key={i} d={d} strokeWidth={i % 5 ? 1 : 2} />;
  });

/** The fine lines of a banknote. */
const guilloche = () =>
  Array.from({ length: 20 }, (_, k) =>
    loop(360, (q) => {
      const r = 92 + 46 * Math.sin(6 * q + k * 0.16) * Math.cos(k * 0.08) + k * 1.5;
      return [290 + r * Math.cos(q), 66 + r * Math.sin(q)];
    }),
  ).join("");

const halftone = () => {
  let d = "";
  for (let row = -2; row < 34; row++) {
    for (let col = -2; col < 46; col++) {
      const x = col * 9 + (row % 2 ? 4.5 : 0);
      const y = row * 8;
      const r = Math.min(4.2, Math.max(0, 1 - Math.hypot((x - 380) / 330, y / 250)) * 5.2);
      if (r > 0.35) d += `M${(x - r).toFixed(1)} ${y}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`;
    }
  }
  return d;
};

const BAR_WIDTHS = [3, 8, 2, 22, 5, 40, 3, 14, 58, 4, 26, 2, 10];
const BAR_OPACITY = [0.9, 0.35, 0.7, 0.55, 0.9, 0.28];
const bars = () => {
  let x = 96;
  return BAR_WIDTHS.map((width, i) => {
    const left = x;
    x += width + 7;
    return (
      <path
        key={i}
        d={`M${left + 120} -10L${left + 120 + width} -10L${left - 128 + width} 309L${left - 128} 309Z`}
        fillOpacity={BAR_OPACITY[i % 6]}
      />
    );
  });
};

/** The folded heart with its outline repeated outwards. */
function Echo({ a, b, id, paint }: { a: string; b: string; id: string; paint: string }) {
  const heart = "M252 62L284 103L316 62";
  const rings = Array.from({ length: 13 }, (_, k) => 13 - k);
  return (
    <>
      <mask id={`${id}-rings`} maskUnits="userSpaceOnUse" x="0" y="0" width="380" height="290">
        <g strokeLinecap="round" strokeLinejoin="round">
          {rings.map((i) => (
            <g key={i}>
              <path d={heart} stroke="#fff" strokeWidth={62 + i * 24} />
              <path d={heart} stroke="#000" strokeWidth={59 + i * 24.11} />
            </g>
          ))}
        </g>
      </mask>
      <rect width="380" height="290" fill={paint} fillOpacity=".8" mask={`url(#${id}-rings)`} />
      <mask id={`${id}-fold`} maskUnits="userSpaceOnUse" x="0" y="0" width="380" height="290">
        <rect width="380" height="290" fill="#fff" />
        <path d="M316 62L284 103" stroke="#000" strokeWidth="72" strokeLinecap="round" />
      </mask>
      <g strokeLinecap="round" strokeWidth="58">
        <path d="M252 62L284 103" stroke={a} mask={`url(#${id}-fold)`} />
        <path d="M316 62L284 103" stroke={b} />
      </g>
    </>
  );
}

/** One motif in the chosen pair, for the top 380 x 290 of a card. `id` is unique on the page. */
export function SimpleBackground(p: { kind: string; palette: PaletteId; id: string }): ReactElement | null {
  const { a, b } = PALETTES[p.palette];
  const paint = `url(#${p.id}-pair)`;
  const drawing = (() => {
    switch (p.kind) {
      case "echo":
        return <Echo a={a} b={b} id={p.id} paint={paint} />;
      case "contours":
        return <g stroke={paint}>{contours()}</g>;
      case "halftone":
        return <path d={halftone()} fill={paint} />;
      case "bars":
        return <g fill={paint}>{bars()}</g>;
      case "guilloche":
        return <path d={guilloche()} stroke={paint} strokeWidth=".8" />;
      default:
        return null;
    }
  })();
  if (!drawing) return null;
  return (
    <svg viewBox="0 0 380 290" preserveAspectRatio="xMidYMin slice" fill="none" aria-hidden className="block size-full">
      <defs>
        <linearGradient id={`${p.id}-pair`} gradientUnits="userSpaceOnUse" x1="120" y1="0" x2="380" y2="170">
          <stop stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      {drawing}
    </svg>
  );
}
