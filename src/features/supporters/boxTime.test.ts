import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoxClock, earnsBoxes, readBoxState, rememberBoxes, shownMinutes } from "./boxTime";
import { DEFAULT_LOOK } from "./looks";
import { SupportersSchema, useSupportersStore } from "./supporters";
import { KickError } from "@/kick/errors";

const MINUTE = 60_000;
const NOON = Date.UTC(2027, 0, 10, 12);

/** A window that ticks every half minute while `active`. */
function setup(answer: () => Promise<{ minutesToday: number; boxes: number }> = async () => ({ minutesToday: 5, boxes: 0 })) {
  const beats: { minute: number; start: boolean }[] = [];
  let now = NOON;
  const open = () =>
    createBoxClock((start) => {
      beats.push({ minute: (now - NOON) / MINUTE, start });
      return answer();
    });
  const run = async (clocks: ReturnType<typeof open>[], minutes: number, active = true) => {
    for (const end = now + minutes * MINUTE; now < end; now += MINUTE / 2) {
      for (const clock of clocks) await clock.tick({ user: 1, active, now });
    }
  };
  return { beats, open, run, sleep: (minutes: number) => void (now += minutes * MINUTE) };
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
});

describe("time for the daily box", () => {
  it("beats at once and then every five minutes", async () => {
    const { beats, open, run } = setup();
    await run([open()], 11);
    expect(beats).toEqual([
      { minute: 0, start: true },
      { minute: 5, start: false },
      { minute: 10, start: false },
    ]);
  });

  it("says nothing while nothing plays and no chat is open", async () => {
    const { beats, open, run } = setup();
    await run([open()], 11, false);
    expect(beats).toEqual([]);
  });

  it("asks again within an hour after a full day, in case the server's day ends later than this computer's", async () => {
    const { beats, open, run } = setup(async () => ({ minutesToday: 60, boxes: 1 }));
    await run([open()], 61);
    expect(beats.map((b) => b.minute)).toEqual([0, 60]);
  });

  it("does not claim the time the computer slept", async () => {
    const { beats, open, run, sleep } = setup();
    const clock = open();
    await run([clock], 7);
    sleep(8 * 60);
    await run([clock], 1);
    expect(beats.at(-1)).toEqual({ minute: 487, start: true });
  });

  it("does not claim a pause", async () => {
    const { beats, open, run } = setup();
    const clock = open();
    await run([clock], 6);
    await run([clock], 30, false);
    await run([clock], 1);
    expect(beats.at(-1)).toEqual({ minute: 36, start: true });
  });

  it("sends from one window only", async () => {
    const { beats, open, run } = setup();
    await run([open(), open()], 11);
    expect(beats.map((b) => b.minute)).toEqual([0, 5, 10]);
  });

  it("rests until midnight UTC once the box is earned", async () => {
    const { beats, open, run, sleep } = setup(async () => ({ minutesToday: 60, boxes: 1 }));
    const clock = open();
    await run([clock], 30);
    expect(beats).toHaveLength(1);
    expect(readBoxState(1)?.boxes).toBe(1);
    sleep(12 * 60);
    await run([clock], 1);
    expect(beats).toHaveLength(2);
  });

  it("asks again only after an hour when the support has ended", async () => {
    const { beats, open, run } = setup(() => Promise.reject(new KickError("http", "refused", { status: 403 })));
    await run([open()], 61);
    expect(beats.map((b) => b.minute)).toEqual([0, 60]);
  });

  it("keeps a new stretch new until the server has heard of it", async () => {
    const { beats, open, run } = setup(() => Promise.reject(new KickError("network", "offline")));
    await run([open()], 6);
    expect(beats).toEqual([
      { minute: 0, start: true },
      { minute: 5, start: true },
    ]);
  });

  it("does not take over the minutes of another account", async () => {
    const { open, run } = setup();
    await run([open()], 1);
    expect(readBoxState(2)).toBeNull();
  });
});

describe("who earns boxes", () => {
  const listed = (past: boolean) => {
    const row = { kickUserId: 1, twitchLogin: null, tier: 1, past, look: DEFAULT_LOOK, accent: false, since: "2026-08-05" };
    useSupportersStore.setState({ json: "", byKickId: new Map(SupportersSchema.parse([row]).map((s) => [s.kickUserId, s])) });
  };
  beforeEach(() => useSupportersStore.setState({ json: "[]", byKickId: new Map() }));

  it("is nobody the app does not know as a supporter, so other people's apps send nothing", () => {
    expect(earnsBoxes(1)).toBe(false);
  });

  it("is a supporter on the list, until the support ends", () => {
    listed(false);
    expect(earnsBoxes(1)).toBe(true);
    listed(true);
    expect(earnsBoxes(1)).toBe(false);
  });

  it("is a supporter who hides their heart and so is not on the list", () => {
    rememberBoxes(1, { boxes: 0, minutesToday: 0, supports: true });
    expect(earnsBoxes(1)).toBe(true);
    expect(earnsBoxes(2)).toBe(false);
  });

  it("is no longer who the server refused", async () => {
    rememberBoxes(1, { boxes: 0, minutesToday: 0, supports: true });
    const { open, run } = setup(() => Promise.reject(new KickError("http", "refused", { status: 403 })));
    await run([open()], 1);
    expect(earnsBoxes(1)).toBe(false);
  });

  it("counts at once when the support starts again after a refusal", async () => {
    const refused = setup(() => Promise.reject(new KickError("http", "refused", { status: 403 })));
    await refused.run([refused.open()], 1);
    rememberBoxes(1, { boxes: 0, minutesToday: 0, supports: true });
    expect(readBoxState(1)?.next).toBe(0);
  });

  it("reads what an older version saved", () => {
    localStorage.setItem("supporter-box", JSON.stringify({ user: 1, next: 5, minutesToday: 3, boxes: 2 }));
    expect(readBoxState(1)).toMatchObject({ boxes: 2, supports: false });
  });
});

describe("the minutes shown between two beats", () => {
  const beatAt = (minutesToday: number, at = NOON) => ({ user: 1, boxes: 0, minutesToday, supports: true, next: at + 5 * MINUTE });

  it("go up by the minute without asking the server", () => {
    const shown = [0, 0.9, 1, 4.5].map((later) => shownMinutes(beatAt(20), 15, NOON + later * MINUTE, true));
    expect(shown).toEqual([20, 20, 21, 24]);
  });

  it("wait for a late beat and never run ahead of it", () => {
    expect(shownMinutes(beatAt(20), 15, NOON + 5.5 * MINUTE, true)).toBe(25);
    expect(shownMinutes(beatAt(20), 15, NOON + 60 * MINUTE, true)).toBe(15);
  });

  it("stand still while nothing plays", () => {
    expect(shownMinutes(beatAt(20), 15, NOON + 4 * MINUTE, false)).toBe(20);
  });

  it("leave the last minute to the server, which gives the box", () => {
    expect(shownMinutes(beatAt(57), 57, NOON + 4 * MINUTE, true)).toBe(59);
    expect(shownMinutes({ ...beatAt(60), next: NOON + 700 * MINUTE }, 55, NOON + MINUTE, true)).toBe(60);
  });

  it("begin again after midnight UTC", () => {
    const midnight = Date.UTC(2027, 0, 11);
    expect(shownMinutes(beatAt(40, midnight - 2 * MINUTE), 0, midnight + 1.5 * MINUTE, true)).toBe(1);
  });

  it("are what the server said when this computer has not counted", () => {
    expect(shownMinutes(null, 42, NOON, true)).toBe(42);
  });
});
