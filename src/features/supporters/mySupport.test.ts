import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getLanguage, setLanguage } from "@/i18n";
import { missingPieces, startLook, uploadStatus } from "./LookEditor";
import { DEFAULT_LOOK } from "./looks";
import { openShop, ownPreview, supportCopy, supportError, type MySupport, type SupportState } from "./mySupport";

const until = Date.UTC(2027, 0, 14, 12);
const me = (state: SupportState, more: Partial<MySupport> = {}) => ({ state, activeUntil: until, nextPaymentAt: null, ...more });
const buttons = (copy: ReturnType<typeof supportCopy>) => copy.buttons.map((b) => `${b.label}: ${b.opens}`);
const says = (copy: ReturnType<typeof supportCopy>) => `${copy.title} ${copy.line} ${copy.hint}`;

describe("supportCopy", () => {
  const before = getLanguage();
  beforeEach(() => setLanguage("en"));
  afterEach(() => setLanguage(before));

  it("offers in each state what can be done about it", () => {
    expect(buttons(supportCopy(me("month")))).toEqual(["Manage payments: portal"]);
    expect(buttons(supportCopy(me("once")))).toEqual(["Extend: shop", "Receipts: portal"]);
    expect(buttons(supportCopy(me("cancelled")))).toEqual(["Resume the subscription: portal", "Manage payments: portal"]);
    expect(buttons(supportCopy(me("failed")))).toEqual(["Fix the payment: portal"]);
    expect(buttons(supportCopy(me("ended", { activeUntil: null })))).toEqual(["Support again: shop", "Receipts: portal"]);
    expect(buttons(supportCopy(me("none", { activeUntil: null })))).toEqual(["Support SideKick: shop"]);
  });

  it("names the next payment only where one will come", () => {
    expect(says(supportCopy(me("month", { nextPaymentAt: until })))).toContain("Next payment on January 14, 2027");
    expect(says(supportCopy(me("month")))).not.toMatch(/next payment/i);
  });

  it("says that nothing more is charged for a one-time payment", () => {
    const text = says(supportCopy(me("once")));
    expect(text).toContain("January 14, 2027");
    expect(text).toContain("Nothing is charged by itself");
    expect(text).not.toMatch(/next payment/i);
  });

  it("names the end of a cancelled subscription and no next payment", () => {
    const text = says(supportCopy(me("cancelled", { nextPaymentAt: until })));
    expect(text).toContain("runs until January 14, 2027");
    expect(text).toContain("No more payments will come");
  });

  it("writes the dates in Czech", () => {
    setLanguage("cs");
    expect(supportCopy(me("once")).title).toBe("Podpora do 14. ledna 2027");
  });
});

describe("missingPieces", () => {
  it("lists what the look needs and the person does not have", () => {
    const look = { ...DEFAULT_LOOK, name: "tiger", frame: "dragon" };
    expect(missingPieces(DEFAULT_LOOK, [])).toEqual([]);
    expect(missingPieces(look, ["name:tiger"]).map((piece) => piece.id)).toEqual(["frame:dragon"]);
  });
});

describe("a look with one's own background", () => {
  const look = { ...DEFAULT_LOOK, background: "own" };

  it("falls back to the basic one when the file is gone, so that other changes can be saved", () => {
    const start = startLook({ look, background: { id: null, status: "rejected" } });
    expect(start.background).toBe("gradient");
    expect(missingPieces(start, [])).toEqual([]);
    expect(startLook({ look, background: null }).background).toBe("gradient");
  });

  it("stays while the file is there", () => {
    expect(startLook({ look, background: { id: "a.mp4", status: "pending" } })).toEqual(look);
  });

  it("is said to be seen by others only when it is worn", () => {
    const approved = { id: "a.mp4", status: "approved" } as const;
    expect(uploadStatus({ look, background: approved })).toMatch(/^Approved\. Everybody/);
    expect(uploadStatus({ look: DEFAULT_LOOK, background: approved })).toMatch(/save the look/);
    expect(uploadStatus({ look: null, background: { id: "a.mp4", status: "pending" } })).toMatch(/save the look/);
    expect(uploadStatus({ look, background: null })).toBeNull();
  });
});

it("shows a new supporter their own days, and the sample only to somebody who never supported", () => {
  const mine = { state: "once", totalDays: 0, since: Date.UTC(2026, 11, 28), look: null, background: null } as MySupport;
  expect(ownPreview(mine)).toMatchObject({ days: 0, tier: 0 });
  expect(ownPreview({ ...mine, state: "none" })).toMatchObject({ days: 126, tier: 1 });
});

it("gives the shop's address when the browser did not open", async () => {
  const error = await openShop().catch((e: unknown) => e);
  expect(supportError(error)).toContain("sidekick.side-systems.eu/support");
});
