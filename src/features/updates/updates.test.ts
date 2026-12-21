import { describe, expect, it } from "vitest";
import { shouldAutoInstall } from "./autoInstall";
import type { UpdateInfo } from "./updates";

const info: UpdateInfo = { version: "1.0.0", notes: "", installable: true, downloadPage: "https://x" };

describe("shouldAutoInstall", () => {
  it("installs an available update in automatic mode while nobody watches", () => {
    expect(shouldAutoInstall({ phase: "available", info, mode: "auto", watching: false })).toBe(true);
  });

  it("waits while a stream is open, and leaves Ask me to the user", () => {
    expect(shouldAutoInstall({ phase: "available", info, mode: "auto", watching: true })).toBe(false);
    expect(shouldAutoInstall({ phase: "available", info, mode: "notify", watching: false })).toBe(false);
  });

  it("is false when the update is not installable", () => {
    expect(shouldAutoInstall({ phase: "available", info: { ...info, installable: false }, mode: "auto", watching: false })).toBe(false);
  });

  it("never installs the made-up preview", () => {
    expect(shouldAutoInstall({ phase: "available", info: { ...info, preview: true }, mode: "auto", watching: false })).toBe(false);
  });
});
