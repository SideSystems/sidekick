import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const stored: Record<string, unknown> = {};

vi.mock("@/lib/persist", () => ({
  readPersisted: async <T>(key: string, schema: z.ZodType<T>) => {
    const parsed = schema.safeParse(stored[key]);
    return parsed.success ? parsed.data : undefined;
  },
  followPersisted: () => {},
  writePersisted: async () => {},
  flushPersisted: async () => {},
}));

const { loadSettings, useSettings } = await import("./settings");

describe("settings", () => {
  it("starts a new install in the SIDEKICK theme and leaves an older one in its look", async () => {
    delete stored["settings"];
    await loadSettings();
    expect(useSettings.getState().theme).toBe("sidekick");
    stored["settings"] = { chatFontSize: "large" };
    await loadSettings();
    expect(useSettings.getState().theme).toBe("gta6");
    stored["settings"] = { theme: "metro" };
    await loadSettings();
    expect(useSettings.getState().theme).toBe("metro");
  });

  it("moves the removed ctrlv.cz uploader to kappalol.com and keeps the other settings", async () => {
    stored["settings"] = { uploaderPreset: "ctrlv", chatFontSize: "large" };
    await loadSettings();
    expect(useSettings.getState()).toMatchObject({ uploaderPreset: "kappalol", chatFontSize: "large" });
    stored["settings"] = { uploaderPreset: "custom" };
    await loadSettings();
    expect(useSettings.getState().uploaderPreset).toBe("custom");
  });

  it("loads settings saved with the removed 67TV keys", async () => {
    stored["settings"] = { emotes67tv: true, tv67Badges: true, chatFontSize: "large" };
    await loadSettings();
    const state = useSettings.getState();
    expect(state.chatFontSize).toBe("large");
    expect("emotes67tv" in state).toBe(false);
    expect("tv67Badges" in state).toBe(false);
  });
});
