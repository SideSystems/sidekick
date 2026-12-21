import { describe, expect, it } from "vitest";
import { utcHourStart } from "./leaderboards";

describe("utcHourStart", () => {
  it("gives the start of this or an earlier UTC hour, to the second", () => {
    const now = new Date("2026-12-14T15:42:07.123Z");
    expect(utcHourStart(now)).toBe("2026-12-14T15:00:00Z");
    expect(utcHourStart(now, 1)).toBe("2026-12-14T14:00:00Z");
  });

  it("crosses midnight", () => {
    expect(utcHourStart(new Date("2026-12-15T00:10:00Z"), 1)).toBe("2026-12-14T23:00:00Z");
  });
});
