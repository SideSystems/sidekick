import { beforeEach, describe, expect, it, vi } from "vitest";
import { leftLiveAt, resumePosition, saveLeftLive, savePosition } from "./resumePosition";

const START = 1_800_000_000_000;
const HOUR = 3_600;
const video = (startedAt = START) => ({ startedAt, durationSeconds: 4 * HOUR });
const at = (seconds: number) => START + seconds * 1000;

describe("where a recording starts", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });

  it("starts where the viewer left the live stream", () => {
    for (let s = HOUR; s <= HOUR + 600; s += 15) saveLeftLive("Demo", at(s));
    expect(resumePosition("1", leftLiveAt("demo", video()))).toBe(HOUR + 600);
  });

  it("keeps the moments of other broadcasts and channels apart", () => {
    saveLeftLive("demo", at(HOUR));
    saveLeftLive("demo", at(30 * HOUR));
    saveLeftLive("other", at(2 * HOUR));
    expect(leftLiveAt("demo", video())).toBe(HOUR);
    expect(leftLiveAt("demo", video(at(29 * HOUR)))).toBe(HOUR);
    expect(leftLiveAt("demo", video(at(10 * HOUR)))).toBe(0);
  });

  it("uses the last visit, not the furthest moment", () => {
    saveLeftLive("demo", at(3 * HOUR));
    saveLeftLive("demo", at(HOUR));
    expect(leftLiveAt("demo", video())).toBe(HOUR);
  });

  it("starts from the beginning when the stream was watched to its end", () => {
    saveLeftLive("demo", at(4 * HOUR - 5));
    expect(leftLiveAt("demo", video())).toBe(0);
  });

  it("prefers the spot in the recording, also when it was finished", () => {
    savePosition("1", 2 * HOUR, 4 * HOUR);
    expect(resumePosition("1", HOUR)).toBe(2 * HOUR);
    savePosition("1", 4 * HOUR - 5, 4 * HOUR);
    expect(resumePosition("1", HOUR)).toBe(0);
  });
});
