import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(async (_command: string, _bytes: Uint8Array, _options: { headers: Record<string, string> }) => ({
  link: "https://kappalol.com/abc",
  deleteUrl: null,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/ipc", () => ({ call: async () => new Uint8Array([1, 2, 3]).buffer }));
const { copyCtrlvPicture, reuploadDiscordImage, uploadClipboardImage, uploadMediaFile } = await import("./upload");
const { useSettings } = await import("@/features/settings/settings");

const file = (type: string) => new File([new Uint8Array([1, 2, 3])], "photo", { type });
const sent = () => {
  const [, bytes, options] = invoke.mock.calls[0]!;
  return { bytes: [...bytes], meta: JSON.parse(decodeURIComponent(options.headers["x-upload-meta"]!)) as { preset: string; mime: string } };
};

describe("uploadMediaFile", () => {
  beforeEach(() => {
    invoke.mockClear();
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close: () => undefined }));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext = () => ({ drawImage: () => undefined });
        convertToBlob = async ({ type }: { type: string }) => new Blob([new Uint8Array([9])], { type });
      },
    );
  });

  it("sends a video as it is to the chosen kappalol.com", async () => {
    useSettings.setState({ uploaderPreset: "kappalol" });
    await expect(uploadMediaFile(file("video/mp4"))).resolves.toBe("https://kappalol.com/abc");
    expect(sent()).toMatchObject({ bytes: [1, 2, 3], meta: { preset: "kappalol", mime: "video/mp4" } });
  });

  it("draws a JPEG again for kappalol.com, which drops where it was taken", async () => {
    useSettings.setState({ uploaderPreset: "kappalol" });
    await uploadMediaFile(file("image/jpeg"));
    expect(sent()).toMatchObject({ bytes: [9], meta: { mime: "image/jpeg" } });
  });

  it("drops a JPEG's metadata from Discord and the clipboard too", async () => {
    useSettings.setState({ uploaderPreset: "kappalol" });
    await reuploadDiscordImage("https://cdn.discordapp.com/attachments/1/2/photo.jpg?ex=1");
    expect(sent()).toMatchObject({ bytes: [9], meta: { mime: "image/jpeg" } });
    invoke.mockClear();
    await uploadClipboardImage(file("image/jpeg"));
    expect(sent()).toMatchObject({ bytes: [9], meta: { mime: "image/jpeg" } });
  });

  it("uploads the same clipboard picture again only when the uploader changed", async () => {
    useSettings.setState({ uploaderPreset: "custom", uploaderCustomUrl: "https://a.example/up" });
    await uploadClipboardImage(file("image/png"));
    await uploadClipboardImage(file("image/png"));
    expect(invoke).toHaveBeenCalledTimes(1);
    useSettings.setState({ uploaderCustomUrl: "https://b.example/up" });
    await uploadClipboardImage(file("image/png"));
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("sends to the uploader the file was prepared for", async () => {
    useSettings.setState({ uploaderPreset: "kappalol" });
    const upload = uploadMediaFile(file("video/mp4"));
    useSettings.setState({ uploaderPreset: "custom" });
    await upload;
    expect(sent().meta.preset).toBe("kappalol");
  });

  it("refuses a file that is too large without reading it", async () => {
    useSettings.setState({ uploaderPreset: "kappalol" });
    const big = file("video/mp4");
    Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 });
    const read = vi.spyOn(big, "arrayBuffer");
    await expect(uploadMediaFile(big)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });

  it("copies a ctrlv.cz picture to kappalol.com even with another uploader set", async () => {
    useSettings.setState({ uploaderPreset: "custom", uploaderCustomUrl: "https://a.example/up" });
    await expect(copyCtrlvPicture("https://ctrlv.cz/PL22")).resolves.toBe("https://kappalol.com/abc");
    expect(sent()).toMatchObject({ bytes: [1, 2, 3], meta: { preset: "kappalol", mime: "image/png" } });
  });
});
