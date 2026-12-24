import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));

/** What the features are built on. These know nothing of any feature, so one can be changed without reading the others. */
const LOWER = ["components", "hooks", "kick", "lib", "platforms"];

/** Settings are read everywhere: the logo is lettered in the theme's own face. */
const ALLOWED = ["components/SideKickLogo.tsx -> settings/settings"];

const found = LOWER.flatMap((layer) =>
  readdirSync(join(SRC, layer), { recursive: true, encoding: "utf8" })
    .map((path) => `${layer}/${path.replaceAll("\\", "/")}`)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path))
    .flatMap((path) =>
      [...readFileSync(join(SRC, path), "utf8").matchAll(/"(?:@|(?:\.\.\/)+)\/?features\/([^"]+)"/g)].map(
        (match) => `${path} -> ${match[1]}`,
      ),
    ),
);

describe("the layers under the features", () => {
  it("import nothing from a feature", () => {
    expect(found.filter((entry) => !ALLOWED.includes(entry))).toEqual([]);
  });

  it("need each of the exceptions", () => {
    expect(ALLOWED.filter((entry) => !found.includes(entry))).toEqual([]);
  });
});
