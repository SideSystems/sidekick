import { afterEach, describe, expect, it } from "vitest";
import { duckLiveAudio, publishVideo } from "./playbackStats";

describe("duckLiveAudio", () => {
  afterEach(() => publishVideo(null));

  it("mutes the stream while ducked and restores it after the last release", () => {
    const video = { muted: false } as HTMLVideoElement;
    publishVideo(video);
    const preview = duckLiveAudio();
    const modal = duckLiveAudio(); // the clip opens as the preview closes
    preview();
    expect(video.muted).toBe(true);
    modal();
    expect(video.muted).toBe(false);
  });

  it("leaves a stream the viewer had muted muted", () => {
    const video = { muted: true } as HTMLVideoElement;
    publishVideo(video);
    const release = duckLiveAudio();
    release();
    release(); // releasing twice is harmless
    expect(video.muted).toBe(true);
  });
});
