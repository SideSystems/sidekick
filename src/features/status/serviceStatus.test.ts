import { describe, expect, it } from "vitest";
import { parseKickStatus, parseTwitchStatus } from "./serviceStatus";

const NOW = Date.parse("2026-12-06T12:00:00Z");

describe("parseKickStatus", () => {
  it("is quiet while every component is operational, even with a stale open incident", () => {
    const page = {
      components: [{ status: "operational" }],
      incidents: [{ title: "Old", resolved: false, publishedDate: "2026-11-28T00:00:00Z" }],
    };
    expect(parseKickStatus(JSON.stringify(page))).toBeNull();
  });

  it("reports the newest open incident while a component is degraded", () => {
    const page = {
      components: [{ status: "degraded" }],
      incidents: [
        { title: "Older", resolved: false, publishedDate: "2026-12-06T02:00:00Z" },
        { title: "Fixed", resolved: true, publishedDate: "2026-12-06T11:00:00Z" },
        { title: "Newest", resolved: false, publishedDate: "2026-12-06T10:00:00Z" },
      ],
    };
    expect(parseKickStatus(JSON.stringify(page), NOW)).toEqual({
      level: "degraded",
      message: "Newest",
      since: Date.parse("2026-12-06T10:00:00Z"),
    });
  });

  it("ignores incidents left open with no update for over 12 hours", () => {
    const page = {
      components: [{ status: "degraded" }],
      incidents: [
        { title: "Forgotten", resolved: false, publishedDate: "2026-12-01T17:13:31Z", lastModifiedAt: "2026-12-01T17:13:31Z" },
        { title: "Updated", resolved: false, publishedDate: "2026-12-01T00:00:00Z", lastModifiedAt: "2026-12-06T09:00:00Z" },
      ],
    };
    expect(parseKickStatus(JSON.stringify(page), NOW)?.message).toBe("Updated");
    page.incidents.pop();
    expect(parseKickStatus(JSON.stringify(page), NOW)).toBeNull();
  });

  it("calls an outage an outage", () => {
    const page = { components: [{ status: "major_outage" }], incidents: [{ title: "Down", publishedDate: "2026-12-06T11:00:00Z" }] };
    expect(parseKickStatus(JSON.stringify(page), NOW)?.level).toBe("outage");
  });
});

describe("parseTwitchStatus", () => {
  it("is quiet when the indicator is none", () => {
    expect(parseTwitchStatus(JSON.stringify({ status: { indicator: "none" }, incidents: [] }))).toBeNull();
  });

  it("uses the incident name and maps major to an outage", () => {
    const page = { status: { indicator: "major", description: "Major outage" }, incidents: [{ name: "Chat is down" }] };
    expect(parseTwitchStatus(JSON.stringify(page))).toEqual({ level: "outage", message: "Chat is down", since: null });
  });
});
