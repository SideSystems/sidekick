import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));

const { openExternal, revealInFolder } = await import("./open");

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts")) files.push(full);
  }
  return files;
}

describe("openExternal", () => {
  it("asks the backend to open the link", async () => {
    call.mockResolvedValue(undefined);
    await openExternal("https://kick.com/xqc");
    expect(call).toHaveBeenCalledWith("open_external", { url: "https://kick.com/xqc" });
  });

  it("rejects when the backend could not open it", async () => {
    call.mockRejectedValue(new Error("nope"));
    await expect(openExternal("https://kick.com/")).rejects.toThrow("nope");
  });
});

describe("revealInFolder", () => {
  it("asks the backend to reveal the path", async () => {
    call.mockResolvedValue(undefined);
    await revealInFolder("/home/u/Downloads/clip.mp4");
    expect(call).toHaveBeenCalledWith("reveal_in_folder", { path: "/home/u/Downloads/clip.mp4" });
  });
});

describe("AppImage opener guard", () => {
  it("keeps @tauri-apps/plugin-opener out of frontend source files", () => {
    const offenders = collectSourceFiles(join(process.cwd(), "src")).filter((file) =>
      readFileSync(file, "utf8").includes("@tauri-apps/plugin-opener"),
    );
    expect(offenders).toEqual([]);
  });
});
