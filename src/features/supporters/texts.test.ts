import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cs } from "@/i18n/cs";
import { LOOKS } from "./looks";

it("has every text of supporters in Czech", () => {
  const dir = "src/features/supporters/";
  const sources = readdirSync(dir)
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
    .map((file) => readFileSync(dir + file, "utf8"));
  const used = sources.flatMap((source) => [
    ...[...source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)+)"/g)].map((m) => m[1]),
    ...[...source.matchAll(/\btn\([^"]+"[^"]+",\s*"([^"]+)"/g)].map((m) => m[1]),
    ...[...source.matchAll(/\b(?:label: |label=|hint=)"([^"]+)"/g)].map((m) => m[1]),
  ]);
  const texts = [...used, ...LOOKS.map((look) => look.label)].filter((text) => text !== "SideKick");
  expect(texts.length).toBeGreaterThan(150);
  expect([...new Set(texts)].filter((text) => !(text! in cs))).toEqual([]);
});
