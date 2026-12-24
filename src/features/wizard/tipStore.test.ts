import { beforeEach, describe, expect, it, vi } from "vitest";
import { readPersisted, writePersisted } from "@/lib/persist";
import { createTip } from "./tipStore";

vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), writePersisted: vi.fn() }));

const next = vi.fn<(preview: boolean) => void>();
const tip = (available?: () => boolean) => createTip({ key: "a-tip", next, available });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readPersisted).mockResolvedValue(undefined);
  vi.mocked(writePersisted).mockResolvedValue(undefined);
});

describe("createTip", () => {
  it("shows once, then leads on", async () => {
    const shown = tip();
    await shown.offer();
    expect(shown.isOpen()).toBe(true);
    expect(next).not.toHaveBeenCalled();
    shown.close();
    expect(shown.isOpen()).toBe(false);
    expect(writePersisted).toHaveBeenCalledExactlyOnceWith("a-tip", true);
    expect(next).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("passes over a tip already seen", async () => {
    vi.mocked(readPersisted).mockResolvedValue(true);
    const seen = tip();
    await seen.offer();
    expect(seen.isOpen()).toBe(false);
    expect(next).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("treats an unreadable mark as seen", async () => {
    vi.mocked(readPersisted).mockRejectedValue(new Error("broken store"));
    const unreadable = tip();
    await unreadable.offer();
    expect(unreadable.isOpen()).toBe(false);
    expect(next).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("previews without a trace and leads to the next preview", () => {
    const previewed = tip();
    previewed.preview();
    expect(previewed.isOpen()).toBe(true);
    previewed.close();
    expect(writePersisted).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("plays alone: nothing is remembered and nothing follows", () => {
    const played = tip(() => false);
    played.play();
    expect(played.isOpen()).toBe(true);
    played.close();
    expect(played.isOpen()).toBe(false);
    expect(writePersisted).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it("leads on again after it was played alone", async () => {
    const again = tip();
    again.play();
    again.close();
    await again.offer();
    again.close();
    expect(next).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("passes over a tip that makes no sense here", async () => {
    const elsewhere = tip(() => false);
    await elsewhere.offer();
    elsewhere.preview();
    expect(elsewhere.isOpen()).toBe(false);
    expect(readPersisted).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([[false], [true]]);
  });
});
