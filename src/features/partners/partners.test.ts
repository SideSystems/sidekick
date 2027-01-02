import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), writePersisted: vi.fn(() => Promise.resolve()) }));

import { editableChannels, isPartner, partnerDiscordId, setPartners, type PartnerMe } from "./partners";

describe("partners", () => {
  it("matches a channel whatever the case of its slug", () => {
    setPartners([{ kickUserId: 1, slug: "rivercat", name: "RiverCat", discordId: "100000000000000001" }]);
    expect(isPartner("RiverCat")).toBe(true);
    expect(partnerDiscordId("RIVERCAT")).toBe("100000000000000001");
    expect(isPartner("x")).toBe(false);
    expect(partnerDiscordId("x")).toBeNull();
  });

  it("ignores a Discord ID that does not look like one", () => {
    setPartners([{ kickUserId: 2, slug: "a", name: "A", discordId: "12" }]);
    expect(isPartner("a")).toBe(true);
    expect(partnerDiscordId("a")).toBeNull();
  });
});

describe("the channels to edit", () => {
  const me: PartnerMe = { kickUserId: 1, status: "approved", discordId: null, isAdmin: false, pendingCount: 0 };
  const own = { kickUserId: 1, slug: "rivercat", name: "Rivercat", avatarUrl: null };

  it("stay when a later question fails", () => {
    expect(editableChannels({ data: { ...me, channel: own }, isError: true }, undefined)).toEqual([own]);
    expect(editableChannels({ data: undefined, isError: true }, undefined)).toEqual([]);
    expect(editableChannels({ data: undefined, isError: false }, undefined)).toBeUndefined();
  });

  it("have a new partner's own before the public list does", () => {
    expect(editableChannels({ data: { ...me, channel: own }, isError: false }, undefined)).toEqual([own]);
    expect(editableChannels({ data: { ...me, status: "pending", channel: own }, isError: false }, undefined)).toEqual([]);
  });
});
