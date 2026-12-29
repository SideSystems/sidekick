import { test } from "node:test";
import assert from "node:assert/strict";
import looks from "../api/_looks.json" with { type: "json" };

const ids = (filter) => looks.filter(filter).map((l) => l.id);

test("every look has its own id, made of its slot and name", () => {
  assert.equal(new Set(ids(() => true)).size, looks.length);
  for (const { id, slot } of looks) assert.match(id, new RegExp(`^${slot}:[a-z]+$`));
});

test("box looks, and only they, have a rarity", () => {
  for (const look of looks) assert.equal(look.rarity !== null, look.gain === "box", look.id);
});

test("each milestone has one look", () => {
  assert.deepEqual(
    ids((l) => l.gain.startsWith("milestone:")),
    ["background:dawn", "background:planet", "background:eclipse", "background:galaxy"],
  );
});

test("boxes hold 111 looks with enough of each rarity", () => {
  const count = (rarity) => ids((l) => l.rarity === rarity).length;
  assert.deepEqual(["common", "rare", "epic", "legendary"].map(count), [50, 33, 18, 10]);
});

test("the basic looks are the ones promised to every supporter", () => {
  assert.deepEqual(ids((l) => l.gain === "basic").sort(), [
    "background:gradient",
    "background:none",
    "frame:none",
    "name:gradient",
    "name:solid",
    "ornament:none",
    "ornament:ring",
    "palette:graphite",
    "palette:ocean",
    "palette:raspberry",
    "palette:sidekick",
  ]);
});

test("a set has all four pieces", () => {
  const sets = Map.groupBy(
    looks.filter((l) => l.set),
    (l) => l.set,
  );
  assert.equal(sets.size, 20);
  for (const [set, pieces] of sets) assert.deepEqual(pieces.map((p) => p.slot).sort(), ["background", "frame", "name", "ornament"], set);
});
