import { describe, expect, it } from "vitest";
import { PlayheadWatchdog } from "./playheadWatchdog";

const stuck = { readyState: 2, ahead: 4, playing: true };

describe("PlayheadWatchdog", () => {
  it("nudges after a second stuck with data buffered ahead, then again if needed", () => {
    const watchdog = new PlayheadWatchdog();
    expect(watchdog.tick({ ...stuck, now: 0 })).toBe(0);
    expect(watchdog.tick({ ...stuck, now: 750 })).toBe(0);
    expect(watchdog.tick({ ...stuck, now: 1_000 })).toBe(0.1);
    expect(watchdog.tick({ ...stuck, now: 1_500 })).toBe(0);
    expect(watchdog.tick({ ...stuck, now: 2_000 })).toBe(0.1);
  });

  it("leaves ordinary rebuffering, pauses and healthy playback alone", () => {
    const watchdog = new PlayheadWatchdog();
    for (let now = 0; now <= 3_000; now += 250) {
      expect(watchdog.tick({ ...stuck, ahead: 0.4, now })).toBe(0);
      expect(watchdog.tick({ ...stuck, playing: false, now })).toBe(0);
      expect(watchdog.tick({ ...stuck, readyState: 4, now })).toBe(0);
    }
  });
});
