import { describe, expect, it, vi } from "vitest";
import { createVideoPool } from "./previewVideos";

function fakeVideo() {
  return { muted: false, volume: 0.3, pause: vi.fn(), removeAttribute: vi.fn(), remove: vi.fn() } as unknown as HTMLVideoElement;
}

describe("createVideoPool", () => {
  it("plays any number of previews in turn in one element", () => {
    const create = vi.fn(fakeVideo);
    const pool = createVideoPool(create);
    for (let i = 0; i < 500; i++) pool.release(pool.take());
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("gives previews on screen at the same time an element each", () => {
    const pool = createVideoPool(fakeVideo);
    expect(pool.take()).not.toBe(pool.take());
  });

  it("takes a returned element off the page, without its source", () => {
    const pool = createVideoPool(fakeVideo);
    const video = pool.take();
    pool.release(video);
    expect(video.pause).toHaveBeenCalled();
    expect(video.removeAttribute).toHaveBeenCalledWith("src");
    expect(video.remove).toHaveBeenCalled();
  });

  it("hands out an element muted, whatever the last preview left", () => {
    const pool = createVideoPool(fakeVideo);
    const video = pool.take();
    video.muted = false;
    video.volume = 0.1;
    pool.release(video);
    expect(pool.take()).toMatchObject({ muted: true, volume: 1 });
  });
});
