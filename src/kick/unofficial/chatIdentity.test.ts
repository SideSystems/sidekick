import { describe, expect, it } from "vitest";
import { identityPayload, parseIdentity, selectedCount, toggleBadge, withColor } from "./chatIdentity";

const response = {
  status: { error: false, code: 200, message: "SUCCESS" },
  data: {
    identity: {
      badges: [
        { type: "broadcaster", text: "Broadcaster", active: true, sort_order: 13 },
        { type: "verified", text: "Verified", active: false, sort_order: 11 },
      ],
      color: "#72ACED",
      badges_v2: [
        {
          name: "level",
          badge_type: "global",
          image_url: "https://ext.cdn.kick.com/chat/badges/35_x.png",
          metadata: { level: 35 },
          selected: false,
          sort_order: 1,
        },
      ],
    },
  },
};

describe("parseIdentity", () => {
  it("reads the colour and both kinds of badge, sorted, into the two sections", () => {
    const identity = parseIdentity(response);
    expect(identity.color).toBe("#72ACED");
    expect(identity.badges.map((b) => [b.key, b.section, b.selected])).toEqual([
      ["picture:level", "global", false],
      ["type:verified", "global", false],
      ["type:broadcaster", "channel", true],
    ]);
    expect(identity.badges[0]?.label).toBe("Level 35");
    expect(identity.badges[0]?.imageUrl).toContain("35_x.png");
  });

  it("rejects another shape", () => {
    expect(() => parseIdentity({ data: {} })).toThrow();
  });
});

describe("editing", () => {
  it("builds the body the website sends", () => {
    let identity = parseIdentity(response);
    identity = toggleBadge(identity, "picture:level");
    expect(identityPayload(identity)).toEqual({ badges: ["broadcaster"], badges_v2: [{ name: "level" }], color: "#72ACED" });
    expect(identityPayload(withColor(identity, ""))).toMatchObject({ color: "" });
  });

  it("turns a badge off again, and keeps a fifth one in a section off", () => {
    const many = {
      status: {},
      data: {
        identity: {
          color: "",
          badges: ["subscriber", "og", "vip", "founder", "sub_gifter"].map((type, i) => ({ type, active: i < 4, sort_order: i })),
          badges_v2: [],
        },
      },
    };
    const identity = parseIdentity(many);
    expect(selectedCount(identity.badges, "channel")).toBe(4);
    expect(toggleBadge(identity, "type:sub_gifter")).toBe(identity);
    const off = toggleBadge(identity, "type:og");
    expect(selectedCount(off.badges, "channel")).toBe(3);
    expect(selectedCount(toggleBadge(off, "type:sub_gifter").badges, "channel")).toBe(4);
  });
});
