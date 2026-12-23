import { afterEach, expect, it } from "vitest";
import { setLanguage, t } from "@/i18n";
import { RESET_CACHE_HINT } from "./diagnostics";

afterEach(() => setLanguage("en"));

it("explains in Czech what a browser cache reset keeps and loses", () => {
  setLanguage("cs");
  expect(t(RESET_CACHE_HINT)).toContain("Nastavení a uložené účty zůstanou");
  expect(t(RESET_CACHE_HINT)).toContain("ztlumení zvuků");
});
