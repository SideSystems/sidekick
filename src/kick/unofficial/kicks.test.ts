import { describe, expect, it } from "vitest";
import { giftRefusal, parseBalance, parseGifts } from "./kicks";

describe("parseBalance", () => {
  it("reads the available balance", () => {
    expect(parseBalance({ data: { balance: { available: 1250, pending: 3 } } })).toBe(1250);
  });
  it("rejects another shape", () => {
    expect(() => parseBalance({ balance: 5 })).toThrow();
  });
});

describe("parseGifts", () => {
  it("keeps the gifts that have a picture, cheapest first", () => {
    const gifts = parseGifts({
      data: [
        { gift_id: "full_send", name: "Full Send", amount: 100, character_limit: 100 },
        { gift_id: "unknown_gift", name: "?", amount: 5 },
        { gift_id: "hell_yeah", name: "Hell Yeah", amount: 1 },
      ],
    });
    expect(gifts.map((g) => g.id)).toEqual(["hell_yeah", "full_send"]);
    expect(gifts[0]?.messageLimit).toBe(0);
    expect(gifts[1]?.messageLimit).toBe(100);
  });
});

describe("giftRefusal", () => {
  it("puts Kick's error types into words", () => {
    expect(giftRefusal({ kind: "http", message: "x", status: 400, detail: "INSUFFICIENT_FUNDS" })).toMatch(/Not enough/);
    expect(giftRefusal({ kind: "http", message: "x", status: 400, detail: "PURCHASING_FOR_OWN_CHANNEL" })).toMatch(/own channel/);
    expect(giftRefusal({ kind: "http", message: "x", status: 500 })).toBe("Kick refused the gift.");
  });
});
