import { describe, expect, it } from "vitest";
import { heartUrl } from "./SupporterHeart";

const svg = (url: string) => decodeURIComponent(url.replace("data:image/svg+xml,", ""));

describe("heartUrl", () => {
  it("is one shared picture per look, so a full chat draws each only once", () => {
    expect(heartUrl(2, "ocean", false)).toBe(heartUrl(2, "ocean", false));
    expect(heartUrl(2, "ocean", false)).not.toBe(heartUrl(2, "lava", false));
  });

  it("wears the person's colours, with white wings and gold after two years", () => {
    expect(svg(heartUrl(2, "ocean", false))).toMatch(/#4a94ff.*#3df0ff/s);
    expect(svg(heartUrl(3, "ocean", false))).toContain("#f5f5f7");
    expect(svg(heartUrl(4, "ocean", false))).toContain("#ffc83d");
  });

  it("is the same grey hollow heart for everyone whose support ended", () => {
    expect(heartUrl(4, "ocean", true)).toBe(heartUrl(0, "lava", true));
    expect(svg(heartUrl(4, "ocean", true))).toContain("#7f8598");
  });
});
