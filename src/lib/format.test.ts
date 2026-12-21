import { describe, expect, it } from "vitest";
import { formatAgo, formatDuration } from "./format";

describe("formatDuration", () => {
  it("formats seconds as h:mm:ss or m:ss", () => {
    expect(formatDuration(38897)).toBe("10:48:17");
    expect(formatDuration(30)).toBe("0:30");
    expect(formatDuration(-5)).toBe("0:00");
  });
});

describe("formatAgo", () => {
  const now = Date.UTC(2026, 9, 5, 12);
  it("picks the largest whole unit", () => {
    expect(formatAgo(now - 3 * 86_400_000, now)).toBe("3 days ago");
    expect(formatAgo(now - 2 * 3_600_000, now)).toBe("2 hours ago");
    expect(formatAgo(now - 10_000, now)).toBe("just now");
  });
});
