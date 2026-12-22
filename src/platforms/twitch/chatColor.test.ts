import { describe, expect, it } from "vitest";
import { colorParam } from "./chatColor";

describe("colorParam", () => {
  it("sends a free colour by name, so it works without Turbo, and any other as hex", () => {
    expect(colorParam("#ff69b4")).toBe("hot_pink");
    expect(colorParam("#9146ff")).toBe("#9146FF");
  });
});
