import { describe, expect, it } from "vitest";
import { discountEncoderWait, ENCODER_WAIT_MS } from "./fragmentLoader";

describe("discountEncoderWait", () => {
  it("keeps back-to-back network reads in the timing", () => {
    expect(discountEncoderWait(100, 500, 502)).toBe(100);
    expect(discountEncoderWait(100, 500, 500 + ENCODER_WAIT_MS)).toBe(100);
  });

  it("removes a wait for the encoder from the timing", () => {
    expect(discountEncoderWait(100, 500, 560)).toBe(160);
  });
});
