import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.fn<(command: string) => Promise<ArrayBuffer>>();
vi.mock("@/lib/ipc", () => ({ call }));
const { nativeClipboardImage, pastedMedia } = await import("./pastedMedia");

const clipboard = (...files: File[]) => ({ files }) as unknown as DataTransfer;
const answer = (...bytes: number[]) => call.mockResolvedValue(new Uint8Array(bytes).buffer);

describe("pastedMedia", () => {
  it("takes the first picture or video", () => {
    const picture = new File(["x"], "a.png", { type: "image/png" });
    expect(pastedMedia(clipboard(new File(["x"], "a.txt", { type: "text/plain" }), picture))).toBe(picture);
    expect(pastedMedia(clipboard())).toBeNull();
  });
});

describe("nativeClipboardImage", () => {
  // In braces: vitest would call a returned mock as the cleanup.
  beforeEach(() => {
    call.mockReset();
  });

  it("reads the picture WebKitGTK left out of the paste, with its type", async () => {
    answer(0x89, 0x50, 0x4e, 0x47);
    expect(await nativeClipboardImage("linux")).toMatchObject({ name: "image.png", type: "image/png", size: 4 });
    answer(0xff, 0xd8, 0xff);
    expect(await nativeClipboardImage("linux")).toMatchObject({ name: "image.jpg", type: "image/jpeg" });
    answer(0x47, 0x49, 0x46, 0x38);
    expect(await nativeClipboardImage("linux")).toMatchObject({ name: "image.gif", type: "image/gif" });
    answer(0x52, 0x49, 0x46, 0x46);
    expect(await nativeClipboardImage("linux")).toMatchObject({ name: "image.webp", type: "image/webp" });
  });

  it("gives nothing for a clipboard without a picture or one that cannot be read", async () => {
    answer();
    expect(await nativeClipboardImage("linux")).toBeNull();
    call.mockRejectedValue(new Error("no answer in time"));
    expect(await nativeClipboardImage("linux")).toBeNull();
  });

  it("does not ask on other systems", async () => {
    expect(await nativeClipboardImage("windows")).toBeNull();
    expect(call).not.toHaveBeenCalled();
  });
});
