import { describe, expect, it } from "vitest";
import { parsePanels } from "./channelPanels";

describe("parsePanels", () => {
  // Shape of kick.com/api/v2/channels/pixelfox/links on 2026-10-05, trimmed.
  const image = (id: number) => ({ url: `https://files.kick.com/images/channel-links/${id}/image.webp` });

  it("orders panels and keeps only safe links and images", () => {
    const panels = parsePanels([
      {
        id: 2,
        order: 1,
        title: "",
        description: "https://streamelements.com/pixelfox/tip",
        link: "https://streamelements.com/pixelfox/tip",
        image: image(2),
      },
      { id: 1, order: 0, title: "", description: "Contact:\ncontact@example.com", link: "", image: image(1) },
      { id: 3, order: 2, title: "Shop", description: "", link: "javascript:alert(1)", image: { url: "https://evil.example/x.png" } },
    ]);
    expect(panels.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(panels[0]).toMatchObject({ title: null, description: "Contact:\ncontact@example.com", link: null });
    expect(panels[1]?.link).toBe("https://streamelements.com/pixelfox/tip");
    expect(panels[2]).toMatchObject({ title: "Shop", link: null, imageUrl: null });
  });

  it("skips malformed and empty panels", () => {
    expect(parsePanels([{ id: "x" }, { id: 5, title: " ", description: null, image: null }])).toEqual([]);
    expect(() => parsePanels({ error: "nope" })).toThrow();
  });
});
