import { describe, expect, it } from "vitest";
import { loopJump } from "./mediaLoop";

const part = { startS: 12, endS: 42 };
const at = (currentTime: number, over = {}) => ({ currentTime, duration: 180, paused: false, ended: false, ...over });

describe("loopJump", () => {
  it("goes to the start from the end of the part and from before it", () => {
    expect(loopJump(at(42), part)).toBe(12);
    expect(loopJump(at(100), part)).toBe(12);
    expect(loopJump(at(5), part)).toBe(12);
  });

  it("leaves alone what is inside, or a moment early after a seek", () => {
    expect(loopJump(at(41.9), part)).toBeNull();
    expect(loopJump(at(11.6), part)).toBeNull();
  });

  it("does not move a paused one, but one that ended", () => {
    expect(loopJump(at(100, { paused: true }), part)).toBeNull();
    expect(loopJump(at(180, { paused: true, ended: true }), part)).toBe(12);
  });

  it("does not chase a part that is not there", () => {
    expect(loopJump(at(5, { duration: 10 }), part)).toBeNull();
  });
});
