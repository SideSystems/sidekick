import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AppNotification } from "./notifications";
import { ThumbnailView } from "./ToastThumbnail";

const live = (patch: Partial<AppNotification> = {}): AppNotification => ({
  id: "n1",
  kind: "live",
  title: "nova_k is live",
  body: "Just Chatting",
  href: "/c/nova_k",
  imageUrl: "https://files.kick.com/images/user/1/profile_image/avatar.webp",
  thumbnailUrl: "https://images.kick.com/video_thumbnails/live.jpg",
  at: 0,
  read: false,
  ...patch,
});

describe("ThumbnailView", () => {
  it("shows the stream's picture and the LIVE mark while it loads", () => {
    const html = renderToStaticMarkup(<ThumbnailView notification={live()} failed={false} />);
    expect(html).toContain('src="https://images.kick.com/video_thumbnails/live.jpg"');
    expect(html).toContain("LIVE");
  });

  it("shows the streamer's avatar instead once the picture has failed", () => {
    const html = renderToStaticMarkup(<ThumbnailView notification={live()} failed />);
    expect(html).not.toContain("video_thumbnails");
    expect(html).toContain("profile_image/avatar.webp");
    expect(html).toContain("LIVE");
  });

  it("falls back to the radio mark when the streamer has no avatar either", () => {
    const html = renderToStaticMarkup(<ThumbnailView notification={live({ imageUrl: null })} failed />);
    expect(html).not.toContain("<img");
    expect(html).toContain("<svg");
    expect(html).toContain("LIVE");
  });
});
