/** The show of a daily box as plain numbers: what is on at a moment. {@link file://./boxLight.ts} and BoxOpening draw it. */
import type { Rarity } from "./looks";

const ORDER: readonly Rarity[] = ["common", "rare", "epic", "legendary"];
/** Between two colours. Slower than three a second: it must not flicker. */
const STEP_MS = 620;
const OPEN_MS = 460;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** Milliseconds from the moment the piece is known. */
export function showTimes(rarity: Rarity) {
  const count = ORDER.indexOf(rarity);
  const steps = Array.from({ length: count }, (_, i) => i * STEP_MS);
  const open = count === 0 ? 0 : count * STEP_MS + 60;
  const suck = open + OPEN_MS;
  // The dark before a legendary piece lasts longest.
  const burst = suck + [200, 260, 340, 620][count]!;
  return { steps, open, suck, burst, end: burst + 1150 };
}

export interface ShowFrame {
  /** 0 to 1: how much light has gathered. */
  charge: number;
  /** The colour: 0 the person's own, 1 rare, 2 epic, 3 legendary, with the way between two. */
  level: number;
  /** Seconds since the colour last changed; large when it has not. */
  pulse: number;
  /** 0 to 1: how far the heart has opened. */
  open: number;
  /** 0 to 1: the light is drawn in before the burst. */
  suck: number;
  /** Seconds since the burst; -1 before it. */
  burst: number;
}

/** `asked`: milliseconds since the click, null before it. `known`: since the piece is known, null while the server draws. */
export function frameAt(rarity: Rarity | null, asked: number | null, known: number | null): ShowFrame {
  const charge = asked === null ? 0 : 0.7 * (1 - Math.exp(-asked / 480));
  if (!rarity || known === null) return { charge, level: 0, pulse: 99, open: 0, suck: 0, burst: -1 };
  const { steps, open, suck, burst } = showTimes(rarity);
  const passed = steps.filter((at) => known >= at);
  return {
    charge: Math.min(1, charge + 0.3 * smooth(known / Math.max(open, 300))),
    level: steps.reduce((sum, at) => sum + smooth((known - at) / 220), 0),
    pulse: passed.length ? (known - passed.at(-1)!) / 1000 : 99,
    open: smooth((known - open) / OPEN_MS),
    suck: known >= burst ? 1 : clamp((known - suck) / (burst - suck) / 0.7) ** 2,
    burst: known >= burst ? (known - burst) / 1000 : -1,
  };
}
