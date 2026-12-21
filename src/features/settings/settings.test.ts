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
  it("loads settings saved with the removed 67TV keys", async () => {
    stored["settings"] = { emotes67tv: true, tv67Badges: true, chatFontSize: "large" };
    await loadSettings();
    const state = useSettings.getState();
    expect(state.chatFontSize).toBe("large");
    expect("emotes67tv" in state).toBe(false);
    expect("tv67Badges" in state).toBe(false);
  });
});
