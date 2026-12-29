import { beforeEach, describe, expect, it, vi } from "vitest";

let progress: (event: { payload: { id: string; percent: number } }) => void = () => undefined;
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_: string, handler: typeof progress) => {
    progress = handler;
    return () => undefined;
  },
}));
const call = vi.fn(async () => undefined);
vi.mock("@/lib/ipc", () => ({ call }));
const uploadMediaFile = vi.fn<(file: File, id: string) => Promise<string>>();
vi.mock("@/features/sidepicker/uploadHost", () => ({ uploadHost: () => "kappalol.com" }));
vi.mock("@/features/sidepicker/upload", () => ({ uploadMediaFile }));
const { cancelUpload, takeWaitingLinks, uploadIntoMessage, useMediaUploads } = await import("./mediaUploads");

const video = new File([new Uint8Array([1])], "clip.mp4", { type: "video/mp4" });
const uploads = () => useMediaUploads.getState().uploads;

describe("uploadIntoMessage", () => {
  beforeEach(() => {
    uploadMediaFile.mockReset();
    useMediaUploads.setState({ uploads: [], links: [] });
  });

  it("shows how far the file is and then puts its link into the message", async () => {
    let finish: (link: string) => void = () => undefined;
    uploadMediaFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const insert = vi.fn(() => true);
    const done = uploadIntoMessage(video, insert);
    expect(uploads()).toMatchObject([{ name: "clip.mp4", video: true, percent: 0, error: null }]);
    progress({ payload: { id: uploads()[0]!.id, percent: 42 } });
    progress({ payload: { id: "another window's", percent: 90 } });
    expect(uploads()).toMatchObject([{ percent: 42 }]);
    finish("https://kappalol.com/abc");
    await done;
    expect(uploads()).toEqual([]);
    expect(insert).toHaveBeenCalledWith("https://kappalol.com/abc");
    expect(takeWaitingLinks()).toEqual([]);
  });

  it("stops an upload and drops its link even when it still comes", async () => {
    let finish: (link: string) => void = () => undefined;
    uploadMediaFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const insert = vi.fn(() => true);
    const done = uploadIntoMessage(video, insert);
    const { id } = uploads()[0]!;
    cancelUpload(id);
    expect(uploads()).toEqual([]);
    expect(call).toHaveBeenCalledWith("cancel_upload", { id });
    finish("https://kappalol.com/abc");
    await done;
    expect(insert).not.toHaveBeenCalled();
    expect(takeWaitingLinks()).toEqual([]);
  });

  it("keeps every link for the next message box when their own is gone", async () => {
    uploadMediaFile.mockResolvedValueOnce("https://kappalol.com/abc").mockResolvedValueOnce("https://kappalol.com/def");
    await uploadIntoMessage(video, () => false);
    await uploadIntoMessage(video, () => false);
    expect(takeWaitingLinks()).toEqual(["https://kappalol.com/abc", "https://kappalol.com/def"]);
    expect(takeWaitingLinks()).toEqual([]);
  });

  it("keeps a failed file with the reason until the next one", async () => {
    uploadMediaFile.mockRejectedValueOnce(new Error("too large"));
    await uploadIntoMessage(video, () => true);
    expect(uploads()).toMatchObject([{ error: "too large" }]);
    uploadMediaFile.mockResolvedValue("https://kappalol.com/abc");
    await uploadIntoMessage(video, () => true);
    expect(uploads()).toEqual([]);
  });
});
