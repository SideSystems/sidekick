import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), writePersisted: vi.fn(async () => undefined), followPersisted: vi.fn() }));
const copyCtrlvPicture = vi.fn<(link: string) => Promise<string>>();
class UploadLimitError extends Error {
  constructor(readonly retryAfterSecs: number | undefined) {
    super("limit");
  }
}
vi.mock("./upload", () => ({ copyCtrlvPicture, UploadLimitError }));
const { moveCtrlvPictures, useCtrlvMove } = await import("./moveCtrlv");
const { removePicture, useSidePicker } = await import("./store");

const picture = (id: string, url: string) => ({ id, url, name: `name ${id}`, favorite: id === "a", addedAt: 1 });
const urls = () => useSidePicker.getState().pictures.map((p) => p.url);

describe("moveCtrlvPictures", () => {
  beforeEach(() => {
    vi.useRealTimers();
    copyCtrlvPicture.mockReset();
    copyCtrlvPicture.mockImplementation(async (link) => `https://kappalol.com/new${link.slice(-1)}`);
    useSidePicker.setState({
      pictures: [picture("a", "https://ctrlv.cz/AA1"), picture("b", "https://i.imgur.com/b.png"), picture("c", "https://ctrlv.sk/CC3")],
    });
  });

  it("changes only the links of ctrlv pictures", async () => {
    await moveCtrlvPictures();
    expect(useSidePicker.getState().pictures).toEqual([
      picture("a", "https://kappalol.com/new1"),
      picture("b", "https://i.imgur.com/b.png"),
      picture("c", "https://kappalol.com/new3"),
    ]);
    expect(useCtrlvMove.getState()).toMatchObject({ running: false, done: 2, total: 2, failed: false, result: { moved: 2, left: 0 } });
  });

  it("keeps the link of a picture that failed and moves the rest", async () => {
    copyCtrlvPicture.mockRejectedValueOnce({ kind: "network", message: "x" });
    await moveCtrlvPictures();
    expect(urls()).toEqual(["https://ctrlv.cz/AA1", "https://i.imgur.com/b.png", "https://kappalol.com/new3"]);
    expect(useCtrlvMove.getState()).toMatchObject({ running: false, failed: true, result: { moved: 1, left: 1 } });
  });

  it("waits as long as kappalol.com asks and then goes on with the same picture", async () => {
    vi.useFakeTimers();
    copyCtrlvPicture.mockRejectedValueOnce(new UploadLimitError(30));
    const move = moveCtrlvPictures();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(copyCtrlvPicture).toHaveBeenCalledTimes(1);
    expect(useCtrlvMove.getState().resumeAt).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    await move;
    expect(useCtrlvMove.getState()).toMatchObject({ resumeAt: null, result: { moved: 2, left: 0 } });
  });

  it("gives up when kappalol.com wants a very long break", async () => {
    copyCtrlvPicture.mockRejectedValueOnce(new UploadLimitError(3600));
    await moveCtrlvPictures();
    expect(copyCtrlvPicture).toHaveBeenCalledTimes(1);
    expect(useCtrlvMove.getState()).toMatchObject({ running: false, result: { moved: 0, left: 2 } });
  });

  it("does not bring back a picture removed during the move", async () => {
    copyCtrlvPicture.mockImplementationOnce(async () => {
      removePicture("a");
      removePicture("c");
      return "https://kappalol.com/new1";
    });
    await moveCtrlvPictures();
    expect(urls()).toEqual(["https://i.imgur.com/b.png"]);
    expect(useCtrlvMove.getState().result).toEqual({ moved: 0, left: 0 });
    expect(copyCtrlvPicture).toHaveBeenCalledTimes(1);
  });
});
