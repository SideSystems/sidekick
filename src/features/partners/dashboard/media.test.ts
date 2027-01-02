import { beforeEach, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));
vi.mock("@/features/supporters/ownBackground", async (real) => ({ ...(await real<object>()), base64: () => Promise.resolve("") }));

import { useMedia, type Media } from "./media";

const icon: Media = { id: "a.png", kind: "icon", status: "pending" };
const canvas = { getContext: () => ({ drawImage() {} }), toBlob: (done: (blob: Blob) => void) => done(new Blob()) };
const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])]);

beforeEach(() => {
  call.mockReset();
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 1, height: 1 }));
  useMedia.setState({ partnerId: 1, items: [] });
});

/** Uploads; the server answers only when the returned function is called. */
async function uploading(answer: Media) {
  let done!: () => void;
  call.mockReturnValueOnce(new Promise((resolve) => (done = () => resolve(answer))));
  const upload = useMedia.getState().upload("icon", PNG);
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  return () => (done(), upload);
}

it("a late answer does not add what the channel opened again already has", async () => {
  const finish = await uploading(icon);
  useMedia.setState({ items: [icon] });
  await finish();
  expect(useMedia.getState().items).toEqual([icon]);
});

it("a late answer adds what the channel opened again does not have yet", async () => {
  const finish = await uploading(icon);
  useMedia.setState({ items: [] });
  await finish();
  expect(useMedia.getState().items).toEqual([icon]);
});

it("a late answer does not bring back what was removed meanwhile", async () => {
  const gone = { ...icon, id: "b.png" };
  const finish = await uploading(gone);
  useMedia.setState({ items: [gone] });
  call.mockResolvedValueOnce(null);
  await useMedia.getState().remove(gone.id);
  await finish();
  expect(useMedia.getState().items).toEqual([]);
});
