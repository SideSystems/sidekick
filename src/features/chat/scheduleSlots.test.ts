import { describe, expect, it } from "vitest";
import { dueSlot, lastSlot, nextSlot, slotLabel } from "./scheduleSlots";

const at = (h: number, m: number, s = 0) => new Date(2026, 9, 6, h, m, s).getTime();

describe("schedule slots", () => {
  it("aligns to the clock", () => {
    expect(lastSlot({ every: 60, offset: 30 }, at(13, 45))).toBe(at(13, 30));
    expect(lastSlot({ every: 30, offset: 0 }, at(13, 29, 59))).toBe(at(13, 0));
    expect(nextSlot({ every: 15, offset: 5 }, at(13, 6))).toBe(at(13, 20));
  });

  it("describes the slots", () => {
    expect(slotLabel(30, 0)).toBe("at :00, :30");
    expect(slotLabel(60, 15)).toBe("at :15");
    expect(slotLabel(5, 2)).toBe("from :02");
  });

  it("sends a slot once, only within the grace time and after the last edit", () => {
    const msg = { every: 60, offset: 0, updatedAt: at(12, 10) };
    expect(dueSlot(msg, 0, at(13, 1))).toBe(at(13, 0));
    expect(dueSlot(msg, at(13, 0), at(13, 2))).toBeNull();
    expect(dueSlot(msg, 0, at(13, 5))).toBeNull();
    expect(dueSlot({ ...msg, updatedAt: at(13, 0, 30) }, 0, at(13, 1))).toBeNull();
  });
});
