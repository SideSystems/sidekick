import { describe, expect, it } from "vitest";
import { formatAgo, formatCountdown, formatDuration, formatMoment } from "./format";

describe("formatDuration", () => {
  it("formats seconds as h:mm:ss or m:ss", () => {
    expect(formatDuration(38897)).toBe("10:48:17");
    expect(formatDuration(30)).toBe("0:30");
    expect(formatDuration(-5)).toBe("0:00");
  });

  it("pads what follows the hours, as a timeout's clock shows it", () => {
    expect(formatDuration(425)).toBe("7:05");
    expect(formatDuration(3729)).toBe("1:02:09");
  });
});

describe("formatCountdown", () => {
  it("counts minutes past an hour, as the poll and prediction countdowns do", () => {
    expect([0, 65, 4500].map(formatCountdown)).toEqual(["0:00", "1:05", "75:00"]);
  });
});

it("tells the time of day to the second, on the next day after midnight", () => {
  const evening = new Date(2026, 11, 28, 23, 59, 59).getTime();
  expect(formatMoment(evening).time).not.toBe(formatMoment(evening - 1000).time);
  expect(formatMoment(evening + 1000).date).toBe(formatMoment(new Date(2026, 11, 29, 12).getTime()).date);
});

describe("formatAgo", () => {
  const now = Date.UTC(2026, 9, 5, 12);
  it("picks the largest whole unit", () => {
    expect(formatAgo(now - 3 * 86_400_000, now)).toBe("3 days ago");
    expect(formatAgo(now - 2 * 3_600_000, now)).toBe("2 hours ago");
    expect(formatAgo(now - 10_000, now)).toBe("just now");
  });
});
