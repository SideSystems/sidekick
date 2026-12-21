import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(import.meta.dirname, "..", "src-tauri");
const overlay = JSON.parse(readFileSync(join(dir, "tauri.nightly.conf.json"), "utf8"));

describe("tauri.nightly.conf.json", () => {
  it("installs beside stable under its own name", () => {
    expect(overlay.identifier).toBe("systems.side.sidekick.nightly");
    expect(overlay.productName).toBe("SideKick Nightly");
  });

  it("names icons that exist", () => {
    expect(overlay.bundle.icon.length).toBeGreaterThan(0);
    for (const icon of overlay.bundle.icon) expect(existsSync(join(dir, icon)), icon).toBe(true);
  });
});
