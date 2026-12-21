import { describe, expect, it } from "vitest";
import { encodeSlugSegment } from "./categories";

describe("encodeSlugSegment", () => {
  it("leaves normal slugs alone", () => expect(encodeSlugSegment("just-chatting")).toBe("just-chatting"));
  it("escapes spaces", () => expect(encodeSlugSegment("Leaf it Alone")).toBe("Leaf%20it%20Alone"));
  it("escapes what encodeURIComponent keeps", () => expect(encodeSlugSegment("Assassin's Creed!")).toBe("Assassin%27s%20Creed%21"));
  it("escapes slashes and dots", () => expect(encodeSlugSegment("a/../b")).toBe("a%2F%2E%2E%2Fb"));
  it("encodes non-ASCII as UTF-8", () => expect(encodeSlugSegment("Pokémon")).toBe("Pok%C3%A9mon"));
});
