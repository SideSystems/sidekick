import { describe, expect, it } from "vitest";
import { parseAbout } from "./webChannel";

describe("parseAbout", () => {
  // Trimmed from kick.com/api/v2/channels/pixelfox on 2026-10-05.
  const pixelfox = {
    followers_count: "42017",
    verified: true,
    banner_image: { url: "https://files.kick.com/images/channel/1879755/banner_image/x.webp" },
    user: {
      bio: " Former Sc2 Semi-Pro ",
      instagram: "pixelfox_tv",
      twitter: "PixelFox_TV",
      youtube: "PixelFox_TV",
      discord: null,
      tiktok: null,
      facebook: null,
    },
    livestream: { language: "Czech", tags: ["Česky", " "], is_mature: false },
    recent_categories: [
      {
        name: "Grand Theft Auto V (GTA)",
        slug: "grand-theft-auto-v",
        viewers: 149080,
        banner: { url: "https://files.kick.com/images/subcategories/8/banner/x" },
      },
    ],
  };

  it("reads bio, followers, socials and stream info", () => {
    const about = parseAbout(pixelfox);
    expect(about).toMatchObject({
      bio: "Former Sc2 Semi-Pro",
      followers: 42017,
      verified: true,
      language: "Czech",
      tags: ["Česky"],
      mature: false,
    });
    expect(about.bannerUrl).toBe(pixelfox.banner_image.url);
    expect(about.socials.map((s) => s.platform)).toEqual(["instagram", "x", "youtube"]);
    expect(about.recentCategories).toEqual([
      {
        name: "Grand Theft Auto V (GTA)",
        slug: "grand-theft-auto-v",
        viewers: 149080,
        imageUrl: "https://files.kick.com/images/subcategories/8/banner/x",
      },
    ]);
  });

  it("degrades to an empty section instead of failing", () => {
    expect(parseAbout({ followers_count: "n/a", banner_image: { url: "https://evil.example/a.png" } })).toMatchObject({
      followers: null,
      bannerUrl: null,
      socials: [],
    });
    expect(parseAbout({ user: "unexpected" }).bio).toBeNull();
  });
});
