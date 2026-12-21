import { describe, expect, it } from "vitest";
import { instagramHandle } from "./instagramLink";

describe("instagramHandle", () => {
  it("reads a profile link, with or without the trailing slash", () => {
    expect(instagramHandle("https://www.instagram.com/rivercat2k")).toBe("rivercat2k");
    expect(instagramHandle("https://www.instagram.com/rivercat2k/")).toBe("rivercat2k");
    expect(instagramHandle("https://instagram.com/some.one_1?igsh=abc")).toBe("some.one_1");
  });

  it("leaves everything else alone", () => {
    expect(instagramHandle("https://www.instagram.com/p/DAbC123/")).toBeNull();
    expect(instagramHandle("https://www.instagram.com/rivercat2k/reels/")).toBeNull();
    expect(instagramHandle("https://www.instagram.com/explore/")).toBeNull();
    expect(instagramHandle("https://www.instagram.com/")).toBeNull();
    expect(instagramHandle("https://instagram.com.evil.com/rivercat2k")).toBeNull();
    expect(instagramHandle("http://www.instagram.com/rivercat2k")).toBeNull();
  });
});
