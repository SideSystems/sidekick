import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), writePersisted: vi.fn(() => Promise.resolve()) }));

import { isPartner, partnerDiscordId, setPartners } from "./partners";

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
