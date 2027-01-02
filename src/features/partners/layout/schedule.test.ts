import { describe, expect, it } from "vitest";
import { clockIn, comingSlots, dayOver, daysAway, isPaused, startsIn, weekdayIn } from "./schedule";

const PRAGUE = "Europe/Prague";
const at = (iso: string) => Date.parse(iso);

describe("comingSlots", () => {
  it("keeps the hour over a clock change", () => {
    const rows = [
      { day: 5, start: "18:00" },
      { day: 6, start: "18:00" },
    ];
    expect(comingSlots(rows, PRAGUE, at("2027-03-27T10:00:00Z")).map((s) => s.start)).toEqual([
      at("2027-03-27T17:00:00Z"),
      at("2027-03-28T16:00:00Z"),
    ]);
  });

  it("counts a stream over midnight as running", () => {
    const [slot] = comingSlots([{ day: 6, start: "23:00", end: "02:00" }], PRAGUE, at("2027-01-04T00:30:00Z"));
    expect(slot).toMatchObject({ start: at("2027-01-03T22:00:00Z"), end: at("2027-01-04T01:00:00Z") });
  });

  it("moves a stream that has ended to next week", () => {
    const rows = [{ day: 0, start: "18:00", end: "20:00", title: "Ranked" }];
    expect(comingSlots(rows, PRAGUE, at("2027-01-04T18:59:00Z"))[0]!.start).toBe(at("2027-01-04T17:00:00Z"));
    expect(comingSlots(rows, PRAGUE, at("2027-01-04T19:01:00Z"))).toEqual([
      { start: at("2027-01-11T17:00:00Z"), end: at("2027-01-11T19:00:00Z"), title: "Ranked" },
    ]);
  });

  it("gives a valid time for an hour the clock change skips", () => {
    const [slot] = comingSlots([{ day: 6, start: "02:30" }], PRAGUE, at("2027-03-27T10:00:00Z"));
    expect(slot!.start).toBeGreaterThanOrEqual(at("2027-03-28T00:30:00Z"));
    expect(slot!.start).toBeLessThanOrEqual(at("2027-03-28T01:30:00Z"));
  });

  it("never ends a stream before it starts when the clock change skips its start", () => {
    const [slot] = comingSlots([{ day: 6, start: "02:30", end: "03:00" }], PRAGUE, at("2027-03-27T10:00:00Z"));
    expect(slot).toMatchObject({ start: at("2027-03-28T01:30:00Z"), end: at("2027-03-28T02:00:00Z") });
    const [whole] = comingSlots([{ day: 6, start: "01:30", end: "03:00" }], PRAGUE, at("2027-03-27T10:00:00Z"));
    expect(whole).toMatchObject({ start: at("2027-03-28T00:30:00Z"), end: at("2027-03-28T01:00:00Z") });
  });

  it("gives the next start of a stream that is running, when asked", () => {
    const rows = [{ day: 0, start: "18:00", end: "22:00" }];
    const now = at("2027-01-04T18:00:00Z");
    expect(comingSlots(rows, PRAGUE, now)[0]!.start).toBe(at("2027-01-04T17:00:00Z"));
    expect(comingSlots(rows, PRAGUE, now, false)[0]!.start).toBe(at("2027-01-11T17:00:00Z"));
  });

  it("sorts by time and leaves out a row without one", () => {
    const rows = [
      { day: 2, start: "18:00" },
      { day: 0, start: "" },
      { day: 1, start: "18:00" },
    ];
    expect(comingSlots(rows, PRAGUE, at("2027-01-04T10:00:00Z")).map((s) => s.start)).toEqual([
      at("2027-01-05T17:00:00Z"),
      at("2027-01-06T17:00:00Z"),
    ]);
    expect(comingSlots([], PRAGUE, 0)).toEqual([]);
  });
});

it("moves the day for a viewer far away", () => {
  expect(weekdayIn(at("2027-01-04T17:00:00Z"), "Asia/Tokyo")).toBe(1);
  expect(weekdayIn(at("2027-01-04T17:00:00Z"), PRAGUE)).toBe(0);
});

it("clockIn is what the clock shows, whatever the offset that day", () => {
  expect(clockIn(at("2027-10-24T16:30:00Z"), PRAGUE)).toBeLessThan(clockIn(at("2027-10-31T18:00:00Z"), PRAGUE));
  expect(clockIn(at("2027-10-30T16:00:00Z"), PRAGUE)).toBe(clockIn(at("2027-10-31T17:00:00Z"), PRAGUE));
});

it("daysAway counts days, not hours", () => {
  expect(daysAway(at("2027-01-04T23:30:00Z"), at("2027-01-04T22:30:00Z"), PRAGUE)).toBe(1);
  expect(daysAway(at("2027-01-04T22:30:00Z"), at("2027-01-04T08:00:00Z"), PRAGUE)).toBe(0);
});

it("a break holds until its day begins in the partner's zone", () => {
  expect(isPaused("2027-02-28", PRAGUE, at("2027-02-27T22:59:59Z"))).toBe(true);
  expect(isPaused("2027-02-28", PRAGUE, at("2027-02-27T23:00:00Z"))).toBe(false);
  expect(isPaused(undefined, PRAGUE, 0)).toBe(false);
});

it("a day is over at its midnight in the partner's zone", () => {
  expect(dayOver("2027-02-01", PRAGUE, at("2027-02-01T22:59:59Z"))).toBe(false);
  expect(dayOver("2027-02-01", PRAGUE, at("2027-02-01T23:00:00Z"))).toBe(true);
});

it("says tomorrow for a stream tomorrow evening, though it is more than a day away", () => {
  const now = at("2027-01-02T10:00:00Z");
  expect(startsIn(at("2027-01-03T22:00:00Z"), now, PRAGUE)).toBe("tomorrow");
  expect(startsIn(at("2027-01-04T17:00:00Z"), now, PRAGUE)).toBe("in 2 days");
  expect(startsIn(at("2027-01-02T17:00:00Z"), now, PRAGUE)).toBe("in 7 hours");
});

it("a date that does not exist is neither a break nor an end", () => {
  expect(isPaused("20277-01-01", "Europe/Prague", Date.now())).toBe(false);
  expect(dayOver("20277-01-01", "Europe/Prague", Date.now())).toBe(false);
});
