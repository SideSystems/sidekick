import { describe, expect, it } from "vitest";
import { sidePanelRoomy, sidePanelWidth } from "./sideTheme";

describe("the SIDEKICK theme's panel", () => {
  it("shows names on ordinary pages and only pictures beside a stream", () => {
    expect(["/", "/browse", "/category/chess", "/events/x"].map(sidePanelRoomy)).toEqual([true, true, true, true]);
    expect(["/c/a", "/t/a", "/c/a/mod", "/c/a/videos/1", "/multi"].map(sidePanelRoomy)).toEqual([false, false, false, false, false]);
  });

  it("gives way in a small window and stops growing in a big one", () => {
    expect([900, 1200, 2560].map((w) => sidePanelWidth(true, w, null))).toEqual([264, 312, 336]);
    expect(sidePanelWidth(false, 2560, null)).toBe(64);
  });

  it("keeps the width the user chose, within limits and only while it shows names", () => {
    expect([100, 400, 900].map((chosen) => sidePanelWidth(true, 2560, chosen))).toEqual([200, 400, 480]);
    expect(sidePanelWidth(true, 1000, 480)).toBe(360);
    expect(sidePanelWidth(false, 2560, 400)).toBe(64);
  });
});
