import { afterEach, describe, expect, it } from "vitest";
import { getLanguage, setLanguage } from "@/i18n";
import { DEFAULT_LOOK } from "./looks";
import { cardNameCss, sinceMonth, stepsDone } from "./SupporterCard";

describe("the supporter card", () => {
  const before = getLanguage();
  afterEach(() => setLanguage(before));

  it("fills the steps of supported time one after another", () => {
    expect(stepsDone(0)).toEqual([0, 0, 0, 0, 0]);
    expect(stepsDone(135)).toEqual([1, 0.5, 0, 0, 0]);
    expect(stepsDone(5000)).toEqual([1, 1, 1, 1, 1]);
  });

  it("writes the month in the form that follows 'od' in Czech", () => {
    setLanguage("cs");
    expect(sinceMonth("2026-03-01")).toBe("března 2026");
    setLanguage("en");
    expect(sinceMonth("2026-03-31")).toBe("March 2026");
  });

  it("outlines animal paints in ink, but not a flag worn over them", () => {
    expect(cardNameCss({ ...DEFAULT_LOOK, name: "tiger" })?.filter).toContain("drop-shadow");
    expect(cardNameCss({ ...DEFAULT_LOOK, name: "tiger", flag: "cz" })?.filter).toBeUndefined();
  });
});
