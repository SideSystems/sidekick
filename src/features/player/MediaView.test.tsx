import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mayHaveNativePlayers } from "@/app/openInApp";
import { engineKnownNow } from "./engineChoice";
import { fallbackStart, lastSpot, MediaView, type MediaViewProps } from "./MediaView";

vi.mock("@/lib/platform", async (original) => ({ ...(await original<object>()), platform: "linux" }));
vi.mock("@/app/openInApp", async (original) => ({ ...(await original<object>()), mayHaveNativePlayers: vi.fn() }));
vi.mock("./engineChoice", async (original) => ({ ...(await original<object>()), engineKnownNow: vi.fn() }));

const nothing = () => undefined;
const markup = (native: boolean, more: Partial<MediaViewProps> = {}) =>
  renderToStaticMarkup(
    <MediaView
      src="https://example.invalid/master.m3u8"
      startAt={0}
      native={native}
      onMedia={nothing}
      onQualities={nothing}
      onLevel={nothing}
      onFailed={nothing}
      {...more}
    />,
  );

beforeEach(() => {
  vi.mocked(mayHaveNativePlayers).mockReturnValue(true);
  vi.mocked(engineKnownNow).mockReturnValue("mpv");
});

describe("fallbackStart", () => {
  it("goes on where mpv was, or starts where it should have", () => {
    expect(fallbackStart({ readyState: 0, currentTime: 0 }, 40)).toBe(40);
    expect(fallbackStart({ readyState: 1, currentTime: 90 }, 40)).toBe(90);
  });
});

describe("lastSpot", () => {
  it("is where it plays, also at 0", () => {
    expect(lastSpot({ readyState: 1, currentTime: 90 }, 40)).toBe(90);
    expect(lastSpot({ readyState: 4, currentTime: 0 }, 40)).toBe(0);
  });

  it("is where it was to start while it opens, or where a seek moved that", () => {
    // A <video> says 0 then, mpv its start or the target.
    expect(lastSpot({ readyState: 0, currentTime: 0 }, 40)).toBe(40);
    expect(lastSpot({ readyState: 0, currentTime: 300 }, 40)).toBe(300);
    // hls.js seeks to its start only with the first data, after the length is known.
    expect(lastSpot({ readyState: 1, currentTime: 0 }, 40)).toBe(40);
    expect(lastSpot(null, 40)).toBe(40);
  });
});

describe("MediaView", () => {
  it("plays in a <video> what mpv may not open", () => {
    expect(markup(false)).toContain("<video");
  });

  it("has no <video> when mpv plays", () => {
    expect(markup(true)).not.toContain("<video");
  });

  it("has no <video> either while the backend is asked", () => {
    vi.mocked(engineKnownNow).mockReturnValue(null);
    expect(markup(true)).not.toContain("<video");
  });

  it("leaves the native player to the windows that can show it", () => {
    vi.mocked(mayHaveNativePlayers).mockReturnValue(false);
    expect(markup(true)).toContain("<video");
  });

  it("repeats the whole of it in a <video>, and fills the box as told", () => {
    expect(markup(false)).not.toContain("loop");
    expect(markup(false, { loop: { startS: 1, endS: 2 } })).not.toContain("loop");
    expect(markup(false, { loop: "all" })).toContain("loop");
    expect(markup(false)).toContain("object-contain");
    expect(markup(false, { fit: "zoom" })).toContain("object-cover");
  });
});
