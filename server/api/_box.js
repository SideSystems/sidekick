// The daily box: how its minutes add up and what falls out. Pure; tested in server/test/box.js.

import { DAY_MS } from "./_support.js";

const MINUTE_MS = 60_000;
/** The app beats every five minutes, so more than six between two beats was not all spent with SideKick. */
const MOST_MINUTES = 6;

/**
 * What one beat adds. `start`: the app has just begun to count, so a longer gap before it was no time with SideKick.
 * `last` is what to keep for the next beat: the seconds of an unfinished minute stay in it.
 */
export function countBeat({ last, now, start }) {
  if (last === null) return { minutes: 0, last: now };
  const from = Math.max(last, now - (now % DAY_MS));
  const minutes = Math.floor((now - from) / MINUTE_MS);
  if (now - last <= MOST_MINUTES * MINUTE_MS) return { minutes: Math.max(0, minutes), last: from + Math.max(0, minutes) * MINUTE_MS };
  return { minutes: start ? 0 : Math.min(MOST_MINUTES, minutes), last: now };
}

const RARITIES = ["common", "rare", "epic", "legendary"];
/** Out of a hundred. The app and the website show the same numbers. */
export const CHANCES = { common: 60, rare: 27, epic: 10, legendary: 3 };
/** The tenth box in a row without an epic or legendary piece gives one. */
const SURE_AFTER = 9;

function rollRarity(roll) {
  let edge = 0;
  return RARITIES.find((rarity) => roll < (edge += CHANCES[rarity]));
}

/**
 * One piece the person does not have, or null when they have them all. `random(n)` gives a whole number from 0 to n - 1;
 * `sinceEpic` counts their boxes since the last epic or legendary piece.
 */
export function drawPiece({ pieces, owned, sinceEpic, random }) {
  const left = (rarity) => pieces.filter((piece) => piece.rarity === rarity && !owned.includes(piece.id));
  const rolled = RARITIES.indexOf(rollRarity(random(100)));
  const sure = sinceEpic >= SURE_AFTER;
  const wanted = sure ? Math.max(rolled, RARITIES.indexOf("epic")) : rolled;
  const lower = RARITIES.slice(0, wanted).reverse();
  const higher = RARITIES.slice(wanted + 1);
  // The promised epic goes up before it goes down.
  const order =
    sure && wanted === RARITIES.indexOf("epic") ? [RARITIES[wanted], ...higher, ...lower] : [RARITIES[wanted], ...lower, ...higher];
  const choice = order.map(left).find((found) => found.length > 0);
  return choice ? choice[random(choice.length)] : null;
}
