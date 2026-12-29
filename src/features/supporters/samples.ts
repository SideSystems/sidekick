import { knownLook, tierFor, type Look } from "./looks";
import type { Supporter } from "./supporters";

const DAY_MS = 86_400_000;

/** Somebody made up who has supported for `days`, to show what a look does. */
export function sample(days: number, look: Partial<Look>): Supporter {
  return {
    kickUserId: 1,
    twitchLogin: null,
    tier: tierFor(days),
    past: false,
    look: knownLook(look),
    ownBackground: null,
    accent: false,
    since: new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10),
    number: null,
    days,
  };
}

/** Everything of one set, in the colours that go with it. */
export const wholeSet = (set: string, palette: Look["palette"]): Partial<Look> => ({
  palette,
  name: set,
  ornament: set,
  frame: set,
  background: set,
});
