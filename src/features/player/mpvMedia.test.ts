import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaEvent } from "./mediaPlayer";
import { MpvMedia } from "./mpvMedia";
import type { NativeStatePayload } from "./nativePlayerHandle";

const fake = vi.hoisted(() => {
  class FakeHandle {
    static last: FakeHandle;
    static nextReady: Promise<void> = Promise.resolve();
    readonly id = 7;
    ready: Promise<void> = FakeHandle.nextReady;
    /** What a command answers; resolves when it is not here. */
    static answers: Record<string, () => Promise<unknown>> = {};
    readonly sent: Array<[string, unknown]> = [];
    private readonly callbacks = new Map<string, (payload: unknown) => void>();
    constructor() {
      FakeHandle.last = this;
    }
    send(command: string, args?: unknown): Promise<unknown> {
      this.sent.push([command, args]);
      return FakeHandle.answers[command]?.() ?? Promise.resolve();
    }
    on(event: string, cb: (payload: unknown) => void): () => void {
      this.callbacks.set(event, cb);
      return () => this.callbacks.delete(event);
    }
    destroy(): void {
      this.sent.push(["close", undefined]);
    }
    emit(event: string, payload: object = {}): void {
      this.callbacks.get(event)?.({ player: this.id, ...payload });
    }
  }
  return { FakeHandle };
});
vi.mock("./nativePlayerHandle", () => ({ NativePlayerHandle: fake.FakeHandle }));

const { FakeHandle } = fake;
const EVENTS: MediaEvent[] = [
  "play",
  "pause",
  "playing",
  "waiting",
  "canplay",
  "timeupdate",
  "progress",
  "seeking",
  "seeked",
  "loadedmetadata",
  "durationchange",
  "volumechange",
  "ended",
  "error",
];

/** A recording that plays; `over` is what the test is about. */
function state(over: Partial<NativeStatePayload> = {}): NativeStatePayload {
  return {
    player: 7,
    paused: false,
    pausedForCache: false,
    timePos: 1,
    demuxerCacheDuration: 3,
    speed: 1,
    volume: 100,
    mute: false,
    width: 1920,
    height: 1080,
    estimatedVfFps: 60,
    frameDropCount: 0,
    idleActive: false,
    eofReached: false,
    duration: 1000,
    seeking: false,
    wallMs: null,
    liveEdgeMs: null,
    variant: 0,
    bufferAheadS: 3,
    ...over,
  };
}

/** What the backend says while no file is open. */
const GAP = {
  timePos: null,
  duration: null,
  eofReached: null,
  seeking: null,
  pausedForCache: null,
  bufferAheadS: null,
  demuxerCacheDuration: null,
};

function create(over: Partial<ConstructorParameters<typeof MpvMedia>[0]> = {}) {
  const callbacks = { onQualities: vi.fn(), onLevel: vi.fn(), onFatal: vi.fn() };
  const media = new MpvMedia({ src: "https://example.invalid/master.m3u8", startAt: 0, preference: "auto", ...callbacks, ...over });
  const handle = FakeHandle.last;
  const events: MediaEvent[] = [];
  for (const event of EVENTS) media.addEventListener(event, () => events.push(event));
  const report = (o?: Partial<NativeStatePayload>) => handle.emit("state", state(o));
  const sent = (command: string) => handle.sent.filter(([c]) => c === command).map(([, args]) => args);
  return { media, handle, events, report, sent, ...callbacks };
}

/** Lets the open and its answer through. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** One that plays at `timePos`, with nothing noted yet. */
async function playing(timePos = 1) {
  const all = create();
  await settle();
  all.report({ timePos });
  all.events.length = 0;
  all.handle.sent.length = 0;
  return all;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeHandle.answers = {};
  FakeHandle.nextReady = Promise.resolve();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("MpvMedia opening", () => {
  it("opens the file with what was set before", async () => {
    const { media, sent } = create({ startAt: 40, preference: 720 });
    media.volume = 0.5;
    media.muted = true;
    media.playbackRate = 1.5;
    await settle();
    expect(sent("open_file")).toEqual([
      { url: "https://example.invalid/master.m3u8", startS: 40, preference: 720, volume: 50, muted: true, rate: 1.5 },
    ]);
  });

  it("has no duration and no readiness until mpv has the file open", async () => {
    const { media, events, report } = create({ startAt: 40 });
    expect(media.duration).toBeNaN();
    await settle();
    report(GAP);
    expect(media.duration).toBeNaN();
    expect(media.readyState).toBe(0);
    // The start, not 0: nobody may save another spot.
    expect(media.currentTime).toBe(40);
    report({ timePos: 0, seeking: true });
    report({ timePos: 40 });
    report({ timePos: 40.2 });
    expect(media.duration).toBe(1000);
    expect(media.readyState).toBeGreaterThanOrEqual(1);
    expect(events.filter((e) => e === "loadedmetadata" || e === "durationchange")).toEqual(["durationchange", "loadedmetadata"]);
  });

  it("starts playing by itself, as a <video> told to play", async () => {
    const { media, events, report } = create();
    expect(media.paused).toBe(true);
    await settle();
    expect(media.paused).toBe(false);
    report(GAP);
    report({ duration: 1000, timePos: 0 });
    expect(events.filter((e) => e !== "progress" && e !== "timeupdate")).toEqual([
      "play",
      "waiting",
      "durationchange",
      "loadedmetadata",
      "canplay",
      "playing",
    ]);
  });

  it("applies what changes while the open is under way after it", async () => {
    let opened = () => {};
    FakeHandle.answers.open_file = () => new Promise<void>((resolve) => (opened = resolve));
    const { media, handle, sent } = create({ startAt: 5 });
    await settle();
    media.pause();
    media.playbackRate = 2;
    media.currentTime = 300;
    media.setPreference(480);
    expect(handle.sent.map(([c]) => c)).toEqual(["open_file"]);
    opened();
    await settle();
    expect(sent("set")).toEqual([{ rate: 2 }, { paused: true }]);
    expect(sent("seek")).toEqual([{ seconds: 300 }]);
    expect(sent("set_quality")).toEqual([{ preference: 480, audioOnlyHeight: null }]);
    expect(media.paused).toBe(true);
    expect(media.currentTime).toBe(300);
  });

  it("opens at a spot chosen before the open, and paused when told so", async () => {
    const { media, events, sent } = create({ startAt: 5 });
    media.currentTime = 300;
    media.pause();
    await settle();
    expect(sent("open_file")).toMatchObject([{ startS: 300 }]);
    expect(sent("seek")).toEqual([]);
    expect(sent("set")).toEqual([{ paused: true }]);
    expect(events).not.toContain("play");
  });

  it("is fatal without its listeners or a core, once", async () => {
    FakeHandle.nextReady = Promise.reject(new Error("no event plugin"));
    const deaf = create();
    await settle();
    expect(deaf.onFatal).toHaveBeenCalledTimes(1);
    expect(deaf.sent("open_file")).toEqual([]);

    FakeHandle.nextReady = Promise.resolve();
    FakeHandle.answers.open_file = () => Promise.reject(new Error("the native player is not ready"));
    const coreless = create();
    await settle();
    coreless.handle.emit("fatal", { message: "x" });
    expect(coreless.onFatal).toHaveBeenCalledTimes(1);
    expect(coreless.events).not.toContain("error");
  });

  it("takes an address mpv may not open as a failed recording", async () => {
    FakeHandle.answers.open_file = () => Promise.reject(new Error("invalid recording URL"));
    const { events, onFatal } = create();
    await settle();
    expect(events).toEqual(["error"]);
    expect(onFatal).not.toHaveBeenCalled();
  });
});

describe("MpvMedia seeking", () => {
  it("reads the target at once and until mpv has arrived", async () => {
    const { media, events, report, sent } = await playing();
    media.currentTime = 500;
    expect(sent("seek")).toEqual([{ seconds: 500 }]);
    expect(events).toEqual(["seeking", "waiting"]);
    expect(media.currentTime).toBe(500);
    // From before mpv got the command.
    report({ timePos: 1.2 });
    report({ timePos: 12, seeking: true });
    expect(media.currentTime).toBe(500);
    expect(events).not.toContain("seeked");
    report({ timePos: 500.1 });
    expect(media.currentTime).toBe(500.1);
    expect(events.filter((e) => e !== "progress")).toEqual(["seeking", "waiting", "timeupdate", "seeked", "canplay", "playing"]);
  });

  it("stays within the recording", async () => {
    const { media, sent } = await playing();
    media.currentTime = -5;
    media.currentTime = 5000;
    expect(sent("seek")).toEqual([{ seconds: 0 }, { seconds: 1000 }]);
  });

  it("waits for the last of several seeks", async () => {
    const { media, events, report } = await playing();
    media.currentTime = 100;
    media.currentTime = 200;
    report({ timePos: 100, seeking: true });
    report({ timePos: 100 });
    expect(media.currentTime).toBe(200);
    report({ timePos: 200, seeking: true });
    report({ timePos: 200 });
    expect(events.filter((e) => e === "seeked")).toHaveLength(1);
  });

  it("ends a seek whose arrival mpv did not report, but not a slow one", async () => {
    const { media, events, report } = await playing();
    media.pause();
    media.currentTime = 500;
    report({ timePos: 500, seeking: true, paused: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(events).not.toContain("seeked");
    // The time follows only with the next state, which a paused mpv never sends.
    report({ timePos: 1, paused: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(events).toContain("seeked");
    expect(media.currentTime).toBe(500);
  });

  it("goes back to where mpv is when it refuses", async () => {
    const { media, events } = await playing(30);
    FakeHandle.answers.seek = () => Promise.reject(new Error("no"));
    media.currentTime = 500;
    await settle();
    expect(media.currentTime).toBe(30);
    expect(events).toContain("seeked");
  });
});

describe("MpvMedia playback", () => {
  it("has buffered what mpv has ahead", async () => {
    const { media, report, events } = create();
    expect(media.buffered.length).toBe(0);
    await settle();
    report({ timePos: 100, bufferAheadS: 20 });
    expect(media.buffered.length).toBe(1);
    expect(media.buffered.start(0)).toBe(100);
    expect(media.buffered.end(0)).toBe(120);
    expect(events).toContain("progress");
  });

  it("keeps its own volume, mute and rate", async () => {
    const { media, events, report, sent } = await playing();
    media.volume = 0.36;
    media.volume = 0.36;
    media.muted = true;
    media.playbackRate = 1.25;
    expect(sent("set")).toEqual([{ volume: 36 }, { muted: true }, { rate: 1.25 }]);
    expect(events).toEqual(["volumechange", "volumechange"]);
    report({ volume: 80, mute: false, speed: 1 });
    expect([media.volume, media.muted, media.playbackRate]).toEqual([0.36, true, 1.25]);
  });

  it("pauses and plays at once, whatever an older state says", async () => {
    const { media, events, report, sent } = await playing();
    media.pause();
    media.pause();
    report({ paused: false });
    expect(media.paused).toBe(true);
    await media.play();
    expect(media.paused).toBe(false);
    expect(events.filter((e) => e !== "progress")).toEqual(["pause", "play", "playing"]);
    expect(sent("set")).toContainEqual({ paused: true });
    expect(sent("set").at(-1)).toEqual({ paused: false });
  });

  it("waits while mpv has no data", async () => {
    const { events, report } = await playing();
    report({ pausedForCache: true });
    report({ pausedForCache: true });
    report();
    expect(events).toEqual(["waiting", "canplay", "playing"]);
  });

  it("has a spot to trust from then on, also on the way back to 0", async () => {
    const { media, report } = await playing(300);
    media.currentTime = 0;
    expect(media.currentTime).toBe(0);
    expect(media.readyState).toBe(2);
    report({ timePos: 0 });
    expect(media.readyState).toBe(4);
    report({ timePos: 0, pausedForCache: true });
    expect(media.readyState).toBe(2);
  });

  it("says nothing of the gap while the quality changes", async () => {
    const { media, events, report, sent, onLevel } = await playing(50);
    media.setPreference(480);
    expect(sent("set_quality")).toEqual([{ preference: 480, audioOnlyHeight: null }]);
    report({ ...GAP, variant: 2 });
    report({ timePos: 0, seeking: true, variant: 2 });
    expect(media.currentTime).toBe(50);
    expect(media.duration).toBe(1000);
    expect(media.readyState).toBe(4);
    expect(media.buffered.end(0)).toBe(53);
    expect(events).toEqual([]);
    expect(onLevel.mock.calls).toEqual([[0], [2]]);
  });

  it("passes the qualities on, also none", () => {
    const { handle, onQualities } = create();
    const list = [{ level: 0, height: 1080, label: "1080p" }];
    handle.emit("qualities", { qualities: list });
    handle.emit("qualities", { qualities: [] });
    expect(onQualities.mock.calls).toEqual([[list], [[]]]);
  });

  it("calls a listener once when asked to, and not after its removal", async () => {
    const { media } = await playing();
    const once = vi.fn();
    const removed = vi.fn();
    media.addEventListener("volumechange", once, { once: true });
    media.addEventListener("volumechange", removed);
    media.removeEventListener("volumechange", removed);
    media.volume = 0.1;
    media.volume = 0.2;
    expect(once).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
  });
});

describe("MpvMedia at the end", () => {
  it("fires ended for the event alone", async () => {
    const { media, handle, events } = await playing(999);
    handle.emit("ended");
    expect(events).toEqual(["pause", "ended"]);
    expect(media.paused).toBe(true);
  });

  it("fires ended every time the end is reached, though mpv tells it once", async () => {
    const { media, handle, events, report, sent } = await playing(999);
    const end = { timePos: 1000, eofReached: true, paused: true, bufferAheadS: 0 };
    report(end);
    handle.emit("ended");
    report(end);
    expect(events.filter((e) => e !== "progress")).toEqual(["timeupdate", "pause", "ended"]);

    media.currentTime = 900;
    // From before mpv got the command.
    report(end);
    report({ timePos: 900, seeking: true, paused: true });
    report({ timePos: 900, paused: true });
    // As a <video>: a seek does not play on.
    expect(media.paused).toBe(true);
    expect(sent("set")).toEqual([]);
    void media.play();
    expect(sent("set")).toEqual([{ paused: false }]);
    report(end);
    expect(events.filter((e) => e === "ended")).toHaveLength(2);
  });

  it("takes an end long before the end for a lost connection, and keeps the spot", async () => {
    const { media, handle, events, report } = await playing(600);
    report({ timePos: 601, eofReached: true, paused: true });
    handle.emit("ended");
    expect(events.filter((e) => e !== "progress")).toEqual(["timeupdate", "error"]);
    await media.play();
    expect(media.currentTime).toBe(601);
  });

  it("plays from the start again", async () => {
    const { media, handle, report } = await playing(999);
    report({ timePos: 1000, eofReached: true, paused: true });
    handle.sent.length = 0;
    await media.play();
    expect(handle.sent).toEqual([
      ["seek", { seconds: 0 }],
      ["set", { paused: false }],
    ]);
    expect(media.paused).toBe(false);
    expect(media.currentTime).toBe(0);
  });

  it("plays on when mpv paused at the end just before a seek away from it", async () => {
    const { media, report, sent } = await playing(999);
    media.currentTime = 100;
    report({ timePos: 1000, eofReached: true, paused: true });
    report({ timePos: 100, paused: true });
    expect(media.paused).toBe(false);
    expect(sent("set")).toEqual([{ paused: false }]);
  });

  it.each([100, 980])("does not take the end from before a seek to %i for a new one when no other state comes", async (target) => {
    const { media, events, report, sent } = await playing(999);
    media.currentTime = target;
    // mpv got to the end just before the command.
    report({ timePos: 1000, eofReached: true, paused: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(events).toContain("seeked");
    expect(events).not.toContain("error");
    expect(events).not.toContain("ended");
    expect(media.currentTime).toBe(target);
    expect(sent("set")).toEqual([{ paused: false }]);
  });

  it("seeks back from the end while the next state is late", async () => {
    const { media, events, report } = await playing(999);
    report({ timePos: 1000, eofReached: true, paused: true });
    events.length = 0;
    media.currentTime = 100;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(events).toContain("seeked");
    expect(events).not.toContain("error");
    report({ timePos: 100, paused: true });
    expect(media.currentTime).toBe(100);
    expect(media.paused).toBe(true);
  });

  it("ends when a seek goes to the end", async () => {
    const { media, events, report } = await playing();
    media.currentTime = 1000;
    report({ timePos: 1000, seeking: true });
    report({ timePos: 999.8, eofReached: true, paused: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(events.slice(-3)).toEqual(["pause", "ended", "canplay"]);
    expect(events).not.toContain("playing");
  });
});

describe("MpvMedia failing", () => {
  it("fires error and keeps the last spot, sending nothing after a pause", async () => {
    const { media, handle, events, report } = await playing(77);
    handle.emit("failed");
    handle.emit("failed");
    expect(events).toEqual(["error"]);
    expect(handle.sent).toEqual([["set", { paused: true }]]);
    handle.sent.length = 0;
    report({ ...GAP, idleActive: true });
    media.setPreference(480);
    await media.play();
    expect(media.currentTime).toBe(77);
    expect(handle.sent).toEqual([]);
    // Where a retry is to go on from.
    media.currentTime = 90;
    expect(media.currentTime).toBe(90);
    expect(handle.sent).toEqual([]);
  });

  it("fails when another quality can't start to load, and silences the one that may still play", async () => {
    const { media, events, sent } = await playing();
    FakeHandle.answers.set_quality = () => Promise.reject(new Error("no"));
    media.setPreference(480);
    await settle();
    expect(events).toEqual(["error"]);
    expect(sent("set")).toEqual([{ paused: true }]);
  });

  it("is quiet when a seek is refused while it opens", async () => {
    const { media, events, sent } = create();
    await settle();
    FakeHandle.answers.seek = () => Promise.reject(new Error("no"));
    media.currentTime = 500;
    await settle();
    expect(events).toContain("error");
    expect(sent("set")).toEqual([{ paused: true }]);
  });

  it("knows whether what takes over is to stay paused, also when it was still opening", async () => {
    let opened = () => {};
    FakeHandle.answers.open_file = () => new Promise<void>((resolve) => (opened = resolve));
    const { media } = create();
    await settle();
    expect(media.staysPaused).toBe(false);
    media.pause();
    expect(media.staysPaused).toBe(true);
    void media.play();
    expect(media.staysPaused).toBe(false);
    // The backend has the file, mpv does not play it yet.
    opened();
    await settle();
    expect(media.readyState).toBe(0);
    expect(media.staysPaused).toBe(false);
    media.pause();
    expect(media.staysPaused).toBe(true);
  });

  it("is silent and closed after destroy, and still knows its spot", async () => {
    const { media, handle, events, report, onQualities, onLevel, onFatal, sent } = await playing(77);
    onLevel.mockClear();
    media.currentTime = 80;
    events.length = 0;
    media.destroy();
    media.destroy();
    expect(sent("close")).toHaveLength(1);
    handle.sent.length = 0;
    report({ timePos: 78, variant: 3 });
    handle.emit("qualities", { qualities: [] });
    handle.emit("failed");
    handle.emit("ended");
    handle.emit("fatal", { message: "x" });
    media.volume = 0.1;
    media.pause();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(events).toEqual([]);
    expect(handle.sent).toEqual([]);
    expect([onQualities, onLevel, onFatal].map((cb) => cb.mock.calls.length)).toEqual([0, 0, 0]);
    expect(media.currentTime).toBe(80);
  });

  it("opens nothing when it is destroyed first", async () => {
    const { media, handle } = create();
    media.destroy();
    await settle();
    expect(handle.sent.map(([c]) => c)).toEqual(["close"]);
  });
});

describe("MpvMedia looping", () => {
  const part = { startS: 12, endS: 42 };

  it("has the loop before the file, and sends each one once", async () => {
    const { media, handle } = create();
    media.setLoop("all");
    media.setLoop("all");
    await settle();
    expect(handle.sent.map(([c]) => c)).toEqual(["set_loop", "open_file"]);
    media.setLoop(null);
    expect(handle.sent.filter(([c]) => c === "set_loop")).toEqual([
      ["set_loop", { range: "all" }],
      ["set_loop", { range: null }],
    ]);
  });

  it("goes back to the start without a seek or an end", async () => {
    const { media, events, report, handle, sent } = await playing(30);
    media.setLoop(part);
    report({ timePos: 41 });
    events.length = 0;
    report({ timePos: 12 });
    // Said once per file, whatever it repeats.
    handle.emit("ended");
    expect(events.filter((e) => e !== "progress")).toEqual(["timeupdate"]);
    expect(media.currentTime).toBe(12);
    expect(media.paused).toBe(false);
    expect(sent("seek")).toEqual([]);
  });

  it("moves into a new part at once while it plays, else with the next play", async () => {
    const { media, sent } = await playing(30);
    media.setLoop({ startS: 50, endS: 80 });
    expect(sent("seek")).toEqual([{ seconds: 50 }]);
    media.pause();
    media.setLoop({ startS: 10, endS: 20 });
    expect(sent("seek")).toHaveLength(1);
    await media.play();
    expect(sent("seek")).toEqual([{ seconds: 50 }, { seconds: 10 }]);
  });

  it("comes back when a seek led out of the part", async () => {
    const { media, report, sent } = await playing(30);
    media.setLoop(part);
    media.currentTime = 100;
    report({ timePos: 100 });
    expect(sent("seek")).toEqual([{ seconds: 100 }, { seconds: 12 }]);
  });

  it("plays again from the part's start when it had ended", async () => {
    const { media, report, sent } = await playing(999);
    report({ timePos: 1000, eofReached: true });
    media.setLoop(part);
    await media.play();
    expect(sent("seek")).toEqual([{ seconds: 12 }]);
  });
});

describe("MpvMedia being listened to", () => {
  it("hands out the sound it just played", async () => {
    FakeHandle.answers.heard = () => Promise.resolve(new Uint8Array([1, 2]).buffer);
    const { media, sent } = await playing(30);
    await expect(media.lastSeconds(12)).resolves.toEqual(new Uint8Array([1, 2]));
    expect(sent("heard")).toEqual([{ seconds: 12 }]);
  });
});
