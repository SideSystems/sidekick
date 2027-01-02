import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ call: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), followPersisted: vi.fn(), writePersisted: vi.fn(() => Promise.resolve()) }));

import { useSettings } from "@/features/settings/settings";
import { paintChannel, toggleChannelLook } from "./useChannelLook";

const LIGHT = { bgType: "color", bg: "#f4f1ea" } as const;

describe("paintChannel", () => {
  it("colours nothing without a background", () => expect(paintChannel({}, true)).toEqual({ page: undefined, chat: undefined }));

  it("writes the chat on the page when it has no card, and leaves a card alone", () => {
    const plain = paintChannel({ page: LIGHT }, true);
    expect(plain.chat).toMatchObject({ light: true, background: undefined });
    expect(paintChannel({ page: LIGHT }, false).chat).toBeUndefined();
  });

  it("sees the page through a clear chat", () => {
    expect(paintChannel({ page: LIGHT, chat: { bgType: "none" } }, false).chat?.light).toBe(true);
    expect(paintChannel({ chat: { bgType: "none" } }, false).chat?.light).toBe(false);
  });
});

describe("toggleChannelLook", () => {
  const now = () => {
    const { partnerBackgrounds, partnerBackgroundsOff } = useSettings.getState();
    return [partnerBackgrounds, partnerBackgroundsOff];
  };
  beforeEach(() => useSettings.setState({ partnerBackgrounds: true, partnerBackgroundsOff: ["mossy"] }));

  it("turns one channel off and on again", () => {
    toggleChannelLook("RiverCat");
    expect(now()).toEqual([true, ["mossy", "rivercat"]]);
    toggleChannelLook("rivercat");
    expect(now()).toEqual([true, ["mossy"]]);
  });

  it("turns them on even when they were off everywhere", () => {
    useSettings.setState({ partnerBackgrounds: false });
    toggleChannelLook("rivercat");
    expect(now()).toEqual([true, ["mossy"]]);
  });
});
