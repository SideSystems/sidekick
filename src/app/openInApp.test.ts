import { describe, expect, it, vi } from "vitest";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { mayHaveNativePlayers } from "./openInApp";

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));

describe("mayHaveNativePlayers", () => {
  it.each([
    ["main", true],
    ["pip-nightowl", true],
    ["clip", true],
    ["sidechat", false],
    ["chat-popout", false],
  ])("%s: %s", (label, expected) => {
    vi.mocked(getCurrentWindow).mockReturnValue({ label } as ReturnType<typeof getCurrentWindow>);
    expect(mayHaveNativePlayers()).toBe(expected);
  });
});
