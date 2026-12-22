import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(async (_command: string, _bytes: Uint8Array, _options: { headers: Record<string, string> }) => ({
  link: "https://kappalol.com/abc",
  deleteUrl: null,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const { uploadMediaFile } = await import("./upload");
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

  it("refuses a video for ctrlv.cz", async () => {
    useSettings.setState({ uploaderPreset: "ctrlv" });
    await expect(uploadMediaFile(file("video/mp4"))).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });
});
