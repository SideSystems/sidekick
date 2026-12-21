import { describe, expect, it } from "vitest";
import { parseSubscriberBadges, subscriberBadgeFor } from "./subscriberBadges";

const raw = {
  subscriber_badges: [
    { months: 6, badge_image: { src: "https://files.kick.com/b/6.png" } },
    { months: 1, badge_image: { src: "https://files.kick.com/b/1.png" } },
    { months: 3, badge_image: { src: "https://evil.example/3.png" } },
    { months: 12, badge_image: null },
  ],
};

describe("subscriber badges", () => {
  const badges = parseSubscriberBadges(raw);

  it("keeps Kick-hosted images, fewest months first", () => {
    expect(badges).toEqual([
      { months: 1, url: "https://files.kick.com/b/1.png" },
      { months: 6, url: "https://files.kick.com/b/6.png" },
    ]);
  });

  it("picks the badge for the most months not above the count", () => {
    expect(subscriberBadgeFor(1, badges)).toBe("https://files.kick.com/b/1.png");
    expect(subscriberBadgeFor(5, badges)).toBe("https://files.kick.com/b/1.png");
    expect(subscriberBadgeFor(40, badges)).toBe("https://files.kick.com/b/6.png");
    expect(subscriberBadgeFor(0, badges)).toBeNull();
    expect(subscriberBadgeFor(3, [])).toBeNull();
  });
});
