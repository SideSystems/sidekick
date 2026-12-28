/** The show of a daily box as plain numbers: what is on at a moment. {@link file://./boxLight.ts} and BoxStage draw it. */
import type { Rarity } from "./looks";

/**
 * Milliseconds from the moment the piece is known. The same for every rarity, so that the waiting gives nothing away.
 * The tracks in public/sounds/box are mixed to these times.
 */
export const SHOW = { beats: [600, 1350, 2450], open: 2850, suck: 3310, burst: 3870, end: 5000 };

/** The colour after each beat. Two rarities look the same until the last one. */
const LEVELS: Record<Rarity, readonly number[]> = {
  common: [0, 0, 0],
  rare: [0, 0, 1],
  epic: [0, 1, 2],
  legendary: [0, 1, 3],
};
/** How long the light holds its breath before each beat: longest before the one that decides. */
const HOLD_MS = [300, 340, 620];

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

export interface ShowFrame {
  /** 0 to 1: how much light has gathered. */
  charge: number;
  /** The colour: 0 the person's own, 1 rare, 2 epic, 3 legendary, with the way between two. */
  level: number;
  /** Seconds since the last beat; large before the first. */
  pulse: number;
  /** 0 to 1: how tightly the heart is drawn together before the next beat. */
  strain: number;
  /** 0 to 1: how far the heart has opened. */
  open: number;
  /** 0 to 1: the light is drawn in before the burst. */
  suck: number;
  /** Seconds since the burst; -1 before it. */
  burst: number;
}

/** `asked`: milliseconds since the click, null before it. `known`: since the piece is known, null while the server draws. */
export function frameAt(rarity: Rarity | null, asked: number | null, known: number | null): ShowFrame {
  const charge = asked === null ? 0 : 0.6 * (1 - Math.exp(-asked / 480));
  if (!rarity || known === null) return { charge, level: 0, pulse: 99, strain: 0, open: 0, suck: 0, burst: -1 };
  const { beats, open, suck, burst } = SHOW;
  const levels = LEVELS[rarity];
  const passed = beats.filter((at) => known >= at).length;
  const next = beats[passed];
  const strain = next === undefined ? 0 : smooth((known - next + HOLD_MS[passed]!) / HOLD_MS[passed]!);
  const last = passed === beats.length - 1 ? strain : 0;
  return {
    charge: Math.min(1, charge + 0.4 * smooth(known / open)) * (1 - 0.55 * last),
    level: beats.reduce((sum, at, i) => sum + (levels[i]! - (levels[i - 1] ?? 0)) * smooth((known - at) / 240), 0),
    pulse: passed ? (known - beats[passed - 1]!) / 1000 : 99,
    strain,
    open: smooth((known - open) / (suck - open)),
    suck: known >= burst ? 1 : clamp((known - suck) / (burst - suck) / 0.7) ** 2,
    burst: known >= burst ? (known - burst) / 1000 : -1,
  };
}
