import { describe, expect, it } from "vitest";
import { buildReel, WINNER_AT } from "./CaseOpening";

const odds = [
  { rarity: "common", chance: 0.4 },
  { rarity: "uncommon", chance: 0.35 },
  { rarity: "epic", chance: 0.25 },
];
const winner = { id: "w", rarity: "legendary", cardUrl: null, thumbnailUrl: "https://content.kick.com/w.png" };

describe("buildReel", () => {
  it("an event box draws only rarities it has prizes for, so no card is blank", () => {
    const pool = [
      { id: "a", rarity: "common", thumbUrl: "https://content.kick.com/a.png" },
      { id: "b", rarity: "uncommon", thumbUrl: "https://content.kick.com/b.png" },
    ];
    const reel = buildReel(pool, odds, winner, true);
    expect(reel[WINNER_AT]?.key).toBe("w-w");
    expect(reel.every((item) => item.image !== null)).toBe(true);
    expect(reel.some((item) => item.rarity === "epic")).toBe(false);
  });

  it("with no prizes known, an event box shows blanks rather than daily cards", () => {
    const reel = buildReel([], odds, winner, true);
    expect(reel.filter((_, i) => i !== WINNER_AT).every((item) => item.image === null)).toBe(true);
  });
});
