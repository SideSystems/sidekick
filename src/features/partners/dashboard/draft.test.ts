import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";

const { call, disk } = vi.hoisted(() => ({ call: vi.fn(), disk: new Map<string, unknown>() }));
vi.mock("@/lib/ipc", () => ({ call }));
vi.mock("@/lib/persist", () => ({
  // As on a real disk: what comes back is a copy, and a broken value is nothing.
  readPersisted: (key: string, schema: { safeParse(v: unknown): { data?: unknown } }) => {
    const saved = disk.get(key);
    return Promise.resolve(saved === undefined ? undefined : schema.safeParse(JSON.parse(JSON.stringify(saved))).data);
  },
  writePersisted: (key: string, value: unknown) => Promise.resolve(void disk.set(key, value)),
}));

import SAMPLE from "../../../../server/testing/layout-sample.json";
import { flushDraft, isDirty, useDraft, type DashboardAnswer } from "./draft";

const spot = { title: undefined, x: 0, y: 0, w: 4, h: 1 };
const link = (id: string, more: object = {}) => ({
  ...spot,
  id,
  type: "link",
  look: "row",
  label: "Shop",
  url: "https://example.com",
  ...more,
});
const answer = (more: Partial<DashboardAnswer> = {}): DashboardAnswer => ({
  kickUserId: 1,
  slug: "rivercat",
  name: "Rivercat",
  avatarUrl: null,
  layout: { v: 1, blocks: [link("a"), link("b", { y: 1 }), link("c", { y: 2 })] },
  at: "2027-01-01T10:00:00+00:00",
  by: "Rivercat",
  spotifyHidden: false,
  blerpHidden: false,
  blerpName: null,
  hasDiscord: true,
  ...more,
});
const draft = () => useDraft.getState();
const spots = () => draft().content.layout.blocks.map(({ id, x, y, w, h }) => [id, x, y, w, h].join(" "));
const block = (id: string) => draft().content.layout.blocks.find((b) => b.id === id)!;
/** Opens the app again: memory is gone, the disk stays. */
const restart = () => useDraft.setState(useDraft.getInitialState(), true);

beforeEach(async () => {
  await flushDraft();
  call.mockReset();
  disk.clear();
  restart();
});

describe("the look", () => {
  const page = { bgType: "color", bg: "#000000" } as const;

  it("stays when blocks change, and is published with them", async () => {
    await draft().open(1, answer());
    draft().setStyle("page", page);
    draft().setStyle("theme", { accent: "#ff0000" });
    draft().remove("c");
    call.mockResolvedValueOnce({ at: "2027-01-01T11:00:00+00:00", by: "Rivercat" });
    expect(await draft().publish()).toBe("ok");
    expect(call.mock.calls[0]![1].body.layout).toMatchObject({ page, theme: { accent: "#ff0000" }, blocks: [{ id: "a" }, { id: "b" }] });
  });

  it("put back to the default is no change", async () => {
    await draft().open(1, answer());
    draft().setStyle("page", page);
    expect(isDirty(draft())).toBe(true);
    draft().setStyle("page", { bgType: undefined, bg: undefined });
    expect(isDirty(draft())).toBe(false);
  });

  it("a theme replaces all four parts but not the blocks' own colours", async () => {
    await draft().open(1, answer());
    draft().update("a", { style: { accent: "#00ff00" } });
    draft().setStyle("zone", page);
    draft().setTheme({ chat: page });
    const { zone, chat } = draft().content.layout;
    expect([zone, chat]).toEqual([undefined, page]);
    expect(block("a").style).toEqual({ accent: "#00ff00" });
  });

  it("survives a restart", async () => {
    await draft().open(1, answer());
    draft().setStyle("chat", { bgType: "none", opacity: 30 });
    await flushDraft();
    restart();
    await draft().open(1, answer());
    expect(draft().content.layout.chat).toEqual({ bgType: "none", opacity: 30 });
  });
});

describe("the blocks", () => {
  it("trying looks and back leaves the others where they were", async () => {
    await draft().open(1, answer());
    const before = spots();
    for (const look of ["card", "button", "card"]) expect(draft().setLook("a", look)).toBe(true);
    expect(spots()).not.toEqual(before);
    expect(draft().setLook("a", "row")).toBe(true);
    expect(spots()).toEqual(before);
    expect(isDirty(draft())).toBe(false);
  });

  it("a change between two looks is not undone by the second", async () => {
    await draft().open(1, answer());
    draft().setLook("a", "card");
    draft().update("a", { label: "New" });
    draft().setLook("a", "row");
    expect(block("a")).toMatchObject({ look: "row", label: "New" });
  });

  it("a wide look of a block at the right edge moves it left", async () => {
    await draft().open(
      1,
      answer({ layout: { v: 1, blocks: [{ ...spot, id: "t", type: "text", look: "plain", text: "", x: 8, w: 4, h: 2 }] } }),
    );
    expect(draft().setLook("t", "banner")).toBe(true);
    expect(block("t")).toMatchObject({ x: 0, w: 12 });
  });

  it("a move that does not fit changes nothing", async () => {
    await draft().open(1, answer());
    const { content } = draft();
    expect(draft().move("a", { x: 9 })).toBe(false);
    expect(draft().move("a", { w: 2 })).toBe(false);
    expect(draft().move("a", { y: 27, h: 2 })).toBe(false);
    expect(draft().content).toBe(content);
  });

  it("adds a block to the first gap or where it is dropped, and only one of most types", async () => {
    await draft().open(1, answer());
    expect(draft().add("team")).toBe(true);
    const { selected } = draft();
    expect(block(selected!)).toMatchObject({ type: "team", x: 4, y: 0 });
    expect(draft().add("team")).toBe(false);
    expect(draft().add("text", { x: 11, y: 0 })).toBe(true);
    expect(block(draft().selected!)).toMatchObject({ x: 8, y: 0 });
    draft().remove(draft().selected!);
    expect(draft().selected).toBeNull();
  });
});

describe("the draft on disk", () => {
  it("a draft survives a restart, one per channel", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Half done", url: "" });
    await flushDraft();
    expect([...disk.keys()]).toEqual(["dashboard-draft-1"]);
    restart();
    await draft().open(2, answer({ kickUserId: 2 }));
    expect(isDirty(draft())).toBe(false);
    await draft().open(1, answer());
    expect(block("a")).toMatchObject({ label: "Half done", url: "" });
    expect(draft().conflict).toBeNull();
    expect(isDirty(draft())).toBe(true);
  });

  it("switching the channel right after a change loses nothing", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Quick" });
    await draft().open(2, answer({ kickUserId: 2 }));
    await draft().open(1, answer());
    expect(block("a")).toMatchObject({ label: "Quick" });
  });

  it("a draft from an older version is a conflict", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Mine" });
    await flushDraft();
    restart();
    await draft().open(1, answer({ at: "2027-01-02T08:00:00+00:00", by: "Mod" }));
    expect(draft().conflict).toEqual({ by: "Mod", at: "2027-01-02T08:00:00+00:00" });
    expect(block("a")).toMatchObject({ label: "Mine" });
  });

  it("discarding returns what is published", async () => {
    await draft().open(1, answer());
    draft().remove("a");
    draft().discard();
    await flushDraft();
    expect(spots()).toHaveLength(3);
    expect(disk.get("dashboard-draft-1")).toBeNull();
  });
});

describe("publishing", () => {
  const edited = async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Mine" });
  };

  it("a successful publish deletes the stored draft", async () => {
    await edited();
    await flushDraft();
    call.mockResolvedValueOnce({ at: "2027-01-02T09:00:00+00:00", by: "Rivercat" });
    expect(await draft().publish()).toBe("ok");
    expect(call).toHaveBeenCalledWith("partners_layout_save", {
      body: {
        partnerId: 1,
        base: "2027-01-01T10:00:00+00:00",
        layout: draft().content.layout,
        spotifyHidden: false,
        blerpHidden: false,
        blerpName: "",
      },
    });
    await flushDraft();
    expect(disk.get("dashboard-draft-1")).toBeNull();
    expect(isDirty(draft())).toBe(false);
    expect(draft()).toMatchObject({ base: "2027-01-02T09:00:00+00:00", by: "Rivercat" });
  });

  it("a change made while publishing stays a draft", async () => {
    await edited();
    let answered = (_: unknown) => {};
    call.mockReturnValueOnce(new Promise((resolve) => (answered = resolve)));
    const published = draft().publish();
    draft().update("a", { label: "Later" });
    answered({ at: "2027-01-02T09:00:00+00:00", by: "Rivercat" });
    expect(await published).toBe("ok");
    expect(block("a")).toMatchObject({ label: "Later" });
    expect(isDirty(draft())).toBe(true);
  });

  it("a refused publish keeps the draft", async () => {
    await edited();
    const { content } = draft();
    call.mockRejectedValueOnce(new KickError("http", "", { status: 403 }));
    expect(await draft().publish()).toBe("no_access");
    call.mockRejectedValueOnce(new KickError("network", ""));
    expect(await draft().publish()).toBe("error");
    call.mockRejectedValueOnce(new KickError("http", "", { status: 409, detail: "changed" }));
    call.mockResolvedValueOnce(answer({ at: "2027-01-02T08:00:00+00:00", by: "Mod" }));
    expect(await draft().publish()).toBe("changed");
    expect(draft().conflict).toEqual({ by: "Mod", at: "2027-01-02T08:00:00+00:00" });
    expect(draft().content).toBe(content);
  });

  it("does not send a block that is not finished", async () => {
    await edited();
    draft().update("a", { url: "" });
    expect(await draft().publish()).toBe("error");
    draft().update("a", { url: "https://example.com" });
    draft().set({ blerpName: "https://example.com/x" });
    expect(await draft().publish()).toBe("error");
    expect(call).not.toHaveBeenCalled();
  });

  it("mine publishes over theirs, theirs drops the draft", async () => {
    const theirs = answer({ at: "2027-01-02T08:00:00+00:00", by: "Mod", layout: { v: 1, blocks: [link("z")] } });
    await edited();
    call.mockResolvedValueOnce(theirs).mockResolvedValueOnce({ at: "2027-01-02T09:00:00+00:00", by: "Rivercat" });
    expect(await draft().resolve("mine")).toBe("ok");
    expect(call).toHaveBeenLastCalledWith("partners_layout_save", { body: expect.objectContaining({ base: theirs.at }) });
    expect(block("a")).toMatchObject({ label: "Mine" });

    draft().update("a", { label: "Again" });
    call.mockResolvedValueOnce(theirs);
    expect(await draft().resolve("theirs")).toBe("ok");
    expect(spots()).toEqual(["z 0 0 4 1"]);
    expect(isDirty(draft())).toBe(false);
    await flushDraft();
    expect(disk.get("dashboard-draft-1")).toBeNull();
  });

  it("does not publish over blocks that only a newer SideKick knows", async () => {
    await draft().open(
      1,
      answer({ layout: { v: 1, blocks: [...SAMPLE.blocks, { ...spot, id: "n", type: "hologram", look: "x", y: 20 }] } }),
    );
    expect(draft().outdated).toBe(true);
    draft().update("a", { label: "x" });
    expect(await draft().publish()).toBe("error");
    expect(call).not.toHaveBeenCalled();
  });
});

describe("nothing is lost", () => {
  const newer = (at = "2027-02-01T10:00:00+00:00") =>
    answer({
      at,
      layout: { v: 1, blocks: [link("a", { style: { color: "red" } }), { ...spot, id: "z", type: "poll", look: "row", y: 1 }] },
    });

  it.each([
    ["an unknown look", { look: "neon" }],
    ["an unknown field", { style: { color: "red" } }],
  ])("%s makes the layout outdated", async (_, more) => {
    await draft().open(1, answer({ layout: { v: 1, blocks: [link("a", more)] } }));
    expect(draft().outdated).toBe(true);
  });

  it("the order of fields does not make a layout outdated", async () => {
    await draft().open(1, answer({ layout: { blocks: [Object.fromEntries(Object.entries(link("a")).reverse())], v: 1 } }));
    expect(draft().outdated).toBe(false);
  });

  it("an outdated layout cannot be edited, so no draft without its blocks is saved", async () => {
    await draft().open(1, newer());
    draft().update("a", { label: "x" });
    draft().remove("a");
    await flushDraft();
    expect(isDirty(draft())).toBe(false);
    expect(disk.get("dashboard-draft-1") ?? null).toBeNull();
  });

  it("a draft refused by a newer layout still meets a conflict after the update", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Mine" });
    call.mockResolvedValueOnce(newer());
    expect(await draft().resolve("mine")).toBe("error");
    await flushDraft();
    restart();
    await draft().open(1, answer({ at: "2027-02-01T10:00:00+00:00" }));
    expect(block("a")).toMatchObject({ label: "Mine" });
    expect(draft().conflict).not.toBeNull();
  });

  it("a wrong date keeps its block in the draft and stops the publish", async () => {
    await draft().open(1, answer({ layout: { v: 1, blocks: [] } }));
    draft().add("code");
    const { id } = draft().content.layout.blocks[0]!;
    draft().update(id, { until: { day: "20277-01-01", tz: "Europe/Prague" } });
    await flushDraft();
    restart();
    await draft().open(1, answer({ layout: { v: 1, blocks: [] } }));
    expect(block(id)).toBeDefined();
    expect(await draft().publish()).toBe("error");
    expect(call).not.toHaveBeenCalled();
  });

  it("pasted characters the server refuses are cleaned", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "My\tshop\u202e\u0007", rows: [{ a: "one\ntwo\u2066" }] });
    expect(block("a")).toMatchObject({ label: "My shop", rows: [{ a: "one\ntwo" }] });
  });

  it("says when there is too much text, and when the server refuses a block", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "ž".repeat(17_000) });
    expect(await draft().publish()).toBe("too_big");
    expect(call).not.toHaveBeenCalled();
    draft().update("a", { label: "Fine" });
    call.mockRejectedValueOnce(new KickError("http", "", { status: 400, detail: "bad_layout" }));
    expect(await draft().publish()).toBe("refused");
  });

  it("a late answer does not bring back what was published before a newer publish", async () => {
    const v2 = { at: "2027-01-02T10:00:00+00:00", by: "Rivercat" };
    const v3 = { at: "2027-01-03T10:00:00+00:00", by: "Rivercat" };
    for (const late of ["answer", "refusal"]) {
      call.mockReset();
      restart();
      disk.clear();
      await draft().open(1, answer());
      draft().update("a", { label: "First" });
      let done!: () => void;
      call.mockReturnValueOnce(
        new Promise(
          (resolve, reject) => (done = () => (late === "answer" ? resolve(v2) : reject(new KickError("http", "", { status: 409 })))),
        ),
      );
      const first = draft().publish();
      await draft().open(2, answer({ kickUserId: 2 }));
      disk.clear();
      await draft().open(1, answer({ at: v2.at, layout: { v: 1, blocks: [link("a", { label: "First" })] } }));
      draft().update("a", { label: "Second" });
      call.mockResolvedValueOnce(v3);
      expect(await draft().publish()).toBe("ok");
      call.mockResolvedValueOnce(answer(v3));
      done();
      await first;
      expect(draft(), late).toMatchObject({ base: v3.at, conflict: null });
      expect(isDirty(draft())).toBe(false);
    }
  });

  it("changes made during a publish survive a switch to another channel", async () => {
    await draft().open(1, answer());
    draft().update("a", { label: "Sent" });
    let done!: (value: object) => void;
    call.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
    const publishing = draft().publish();
    draft().update("a", { label: "Later" });
    await draft().open(2, answer({ kickUserId: 2 }));
    done({ at: "2027-01-03T10:00:00+00:00", by: "Rivercat" });
    expect(await publishing).toBe("ok");
    await draft().open(1, answer({ at: "2027-01-03T10:00:00+00:00", layout: { v: 1, blocks: [link("a", { label: "Sent" })] } }));
    expect(block("a")).toMatchObject({ label: "Later" });
    expect(draft().conflict).toBeNull();
  });
});
