import { describe, expect, it } from "vitest";
import { lastSeconds } from "./clipCommand";

describe("lastSeconds", () => {
  it("takes the end of the buffer, a second short of it", () => {
    expect(lastSeconds(30, 180)).toEqual({ start: 149, duration: 30 });
    expect(lastSeconds(30, 180.7)).toEqual({ start: 149, duration: 30 });
  });

  it("keeps to Kick's limits and to what the buffer holds", () => {
    expect(lastSeconds(10, 180)).toEqual({ start: 169, duration: 10 });
    expect(lastSeconds(500, 180)).toEqual({ start: 0, duration: 180 });
    expect(lastSeconds(30, 20)).toEqual({ start: 0, duration: 20 });
  });

  it("never starts before the buffer", () => {
    expect(lastSeconds(30, 31)).toEqual({ start: 0, duration: 30 });
    expect(lastSeconds(60, 61).start).toBe(0);
  });
});
