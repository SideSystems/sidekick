import { describe, expect, it } from "vitest";
import { socialLink } from "./socials";

describe("socialLink", () => {
  it("builds profile links from handles", () => {
    expect(socialLink("instagram", "pixelfox_tv")).toEqual({
      platform: "instagram",
      label: "pixelfox_tv",
      url: "https://www.instagram.com/pixelfox_tv",
    });
    expect(socialLink("x", "@PixelFox_TV")?.url).toBe("https://x.com/PixelFox_TV");
    expect(socialLink("youtube", "PixelFox_TV")?.url).toBe("https://www.youtube.com/@PixelFox_TV");
    expect(socialLink("discord", "abc123")?.url).toBe("https://discord.gg/abc123");
  });

  it("accepts full https URLs on the platform's own domain", () => {
    expect(socialLink("youtube", "https://www.youtube.com/@PixelFox_TV/")).toMatchObject({ label: "PixelFox_TV" });
    expect(socialLink("x", "https://twitter.com/pixelfox")?.url).toBe("https://twitter.com/pixelfox");
  });

  it("drops empty, foreign or unsafe values", () => {
    expect(socialLink("instagram", null)).toBeNull();
    expect(socialLink("instagram", "  ")).toBeNull();
    expect(socialLink("instagram", "https://evil.example/pixelfox")).toBeNull();
    expect(socialLink("instagram", "https://instagram.com.evil.example/x")).toBeNull();
    expect(socialLink("instagram", "http://instagram.com/pixelfox")).toBeNull();
    expect(socialLink("instagram", "javascript:alert(1)")).toBeNull();
    expect(socialLink("instagram", "a b/../c")).toBeNull();
  });
});

describe("opener permission", () => {
  it("opens only https and mailto links", async () => {
    const { default: capability } = await import("../../src-tauri/capabilities/main.json");
    const opener = capability.permissions.find((p) => typeof p === "object" && p.identifier === "opener:allow-open-url");
    const urls = (opener as { allow: { url: string }[] }).allow.map((a) => a.url);
    expect(urls.sort()).toEqual(["https://*", "mailto:*"]);
  });
});
