import { afterEach, describe, expect, it } from "vitest";
import { cs, csFiles } from "./cs";
import { setLanguage, t, tn } from "./index";

afterEach(() => setLanguage("en"));

describe("t", () => {
  it("leaves English as it is and fills the placeholders", () => {
    expect(t("Banned {username}", { username: "xqc" })).toBe("Banned xqc");
  });

  it("translates into Czech, fills the placeholders, and keeps a text the dictionary lacks", () => {
    setLanguage("cs");
    expect(t("Banned {username}", { username: "xqc" })).toBe("xqc zabanován");
    expect(t("A text nobody translated")).toBe("A text nobody translated");
    expect(t(undefined)).toBeUndefined();
  });
});

describe("tn", () => {
  it("picks the English singular or plural", () => {
    expect(tn(1, "{count} month", "{count} months")).toBe("1 month");
    expect(tn(3, "{count} month", "{count} months")).toBe("3 months");
  });

  it("picks the Czech form for 1, 2 to 4 and the rest", () => {
    setLanguage("cs");
    expect([1, 2, 4, 5, 0, 11, 22].map((n) => tn(n, "{count} month", "{count} months"))).toEqual([
      "1 měsíc",
      "2 měsíce",
      "4 měsíce",
      "5 měsíců",
      "0 měsíců",
      "11 měsíců",
      "22 měsíců",
    ]);
  });
});

describe("the Czech dictionary", () => {
  const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(",");

  it("has no text in two files", () => {
    const files = new Map<string, string[]>();
    for (const [file, texts] of Object.entries(csFiles))
      for (const en of Object.keys(texts)) files.set(en, [...(files.get(en) ?? []), file]);
    expect([...files].filter(([, found]) => found.length > 1)).toEqual([]);
  });

  it("keeps every placeholder of its English text", () => {
    const broken = Object.entries(cs).filter(([en, czech]) => !en.startsWith("{count} ") && placeholders(en) !== placeholders(czech));
    expect(broken.map(([en]) => en)).toEqual([]);
  });

  it("writes a text asked for with tn in three forms", () => {
    const counted = [
      "{count} months",
      "{count} subscriptions",
      "{count} viewers",
      "{count} replies",
      "{count} people",
      "{count} friends",
      "{count} minutes",
      "{count} hours",
      "{count} days",
    ];
    for (const en of counted) expect([en, cs[en]?.split("|").length]).toEqual([en, 3]);
  });
});
