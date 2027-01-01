import { describe, expect, it } from "vitest";
import { parseBan, parseNotifications, parseSubMonths } from "./kickEmotes";

const NOW = Date.parse("2026-10-07T12:00:00Z");

describe("parseBan", () => {
  it("reads a running timeout", () => {
    expect(parseBan({ banned: { expires_at: "2026-10-07T12:05:00Z", permanent: false } }, NOW)).toEqual({
      permanent: false,
      expiresAt: Date.parse("2026-10-07T12:05:00Z"),
    });
  });

  it("reads a permanent ban", () => {
    expect(parseBan({ banned: { expires_at: null, permanent: true } }, NOW)).toEqual({ permanent: true, expiresAt: null });
  });

  it("ignores a timeout that already ended, and a missing record", () => {
    expect(parseBan({ banned: { expires_at: "2026-10-07T11:00:00Z", permanent: false } }, NOW)).toBeNull();
    expect(parseBan({ subscription: null }, NOW)).toBeNull();
    expect(parseBan(null, NOW)).toBeNull();
  });
});

describe("parseNotifications", () => {
  it("reads the bell, and takes a missing value for off", () => {
    expect(parseNotifications({ has_notifications: true })).toBe(true);
    expect(parseNotifications({ has_notifications: false })).toBe(false);
    expect(parseNotifications({ has_notifications: 1 })).toBe(true);
    expect(parseNotifications({ subscription: null })).toBe(false);
  });
});

describe("parseSubMonths", () => {
  it("reads subscription duration when subscribed", () => {
    expect(parseSubMonths({ subscription: { duration: 14, origin: "stripe" } })).toBe(14);
  });

  it("returns 0 when not subscribed or missing", () => {
    expect(parseSubMonths({ subscription: null })).toBe(0);
    expect(parseSubMonths({ subscription: { duration: 0 } })).toBe(0);
    expect(parseSubMonths(null)).toBe(0);
  });
});
