import { describe, expect, it } from "vitest";
import { ANNOUNCEMENTS, compareVersions, oldNews, parseNotes, releasesSince } from "./whatsNew";

const note = (version: string, notes = "Headline.\n\n- one"): { version: string; date: null; notes: string } => ({
  version,
  date: null,
  notes,
});

describe("compareVersions", () => {
  it("compares numerically", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("0.4.0", "0.4.0")).toBe(0);
    expect(compareVersions("v0.3.4", "0.4.0")).toBeLessThan(0);
  });

  it("is null for something that is not a version", () => {
    expect(compareVersions("nightly", "0.4.0")).toBeNull();
  });
});

describe("releasesSince", () => {
  const items = [note("0.4.0"), note("0.3.5"), note("0.3.4"), note("0.3.3"), note("0.5.0")];

  it("keeps what came after the last seen up to the current one, newest first", () => {
    expect(releasesSince(items, "0.3.4", "0.4.0").map((r) => r.version)).toEqual(["0.4.0", "0.3.5"]);
  });

  it("skips releases without notes and caps the count", () => {
    expect(releasesSince([note("0.4.0", "  "), note("0.3.5")], "0.3.0", "0.4.0").map((r) => r.version)).toEqual(["0.3.5"]);
    const many = ["0.3.1", "0.3.2", "0.3.3", "0.3.4", "0.3.5"].map((v) => note(v));
    expect(releasesSince(many, "0.3.0", "0.3.5")).toHaveLength(3);
  });
});

describe("oldNews", () => {
  it("skips what a new user's app already had on their first update, and keeps what came after", () => {
    const skipped = oldNews("0.8.23", []);
    expect(skipped).toContain("wrapped-welcome");
    expect(skipped).not.toContain("discord-welcome");
  });

  it("skips the themes too on a new user's first update", () => {
    const waiting = Object.keys(ANNOUNCEMENTS).filter((key) => !oldNews("0.9.0", []).includes(key));
    expect(waiting).toEqual(["sidekick-theme-welcome", "supporters-welcome"]);
  });

  it("leaves what is still waiting to someone who has seen some", () => {
    expect(oldNews("0.8.28", ["wrapped-welcome"])).toEqual([]);
  });

  it("knows every dialog by the key it remembers itself under", () => {
    const sources = Object.values(
      import.meta.glob<string>(["./*Welcome.tsx", "./*Tip.tsx", "../bigpicture/BigPictureIntro.tsx", "!./LeonidaWelcome.tsx"], {
        query: "?raw",
        import: "default",
        eager: true,
      }),
    );
    const keys = sources.map((source) => /const STORAGE_KEY = "([^"]+)"/.exec(source)?.[1]);
    expect(keys.sort()).toEqual(Object.keys(ANNOUNCEMENTS).sort());
  });
});

describe("parseNotes", () => {
  it("takes the first line as the headline and the dashes as a list", () => {
    expect(parseNotes("Sign-in fix.\r\n\r\n- Fixed a thing\n- Fixed another\n", "cs")).toEqual({
      headline: "Sign-in fix.",
      blocks: [{ kind: "list", items: ["Fixed a thing", "Fixed another"] }],
    });
    expect(parseNotes("- only a list", "en")).toEqual({ headline: "", blocks: [{ kind: "list", items: ["only a list"] }] });
  });

  it("keeps headings, subheadings, text and lists in the order written", () => {
    expect(parseNotes("## Big one\nSome words.\n## New\n### Part\n* item\n## Fixes\n- fix", "en")).toEqual({
      headline: "Big one",
      blocks: [
        { kind: "text", text: "Some words." },
        { kind: "section", text: "New" },
        { kind: "subsection", text: "Part" },
        { kind: "list", items: ["item"] },
        { kind: "section", text: "Fixes" },
        { kind: "list", items: ["fix"] },
      ],
    });
  });

  it("picks the language, and English where that one is missing", () => {
    const both = "# English\nHello.\n- one\n\n# Čeština\nAhoj.\n- jedna\n";
    expect(parseNotes(both, "en")).toEqual({ headline: "Hello.", blocks: [{ kind: "list", items: ["one"] }] });
    expect(parseNotes(both, "cs")).toEqual({ headline: "Ahoj.", blocks: [{ kind: "list", items: ["jedna"] }] });
    expect(parseNotes("# English\nHello.", "cs").headline).toBe("Hello.");
  });

  it("finds the same sections in both languages of every bilingual release", () => {
    const files = import.meta.glob<string>("../../../release-notes/*.md", { query: "?raw", import: "default", eager: true });
    const bilingual = Object.entries(files).filter(([, text]) => /^# Čeština\s*$/m.test(text));
    expect(bilingual.length).toBeGreaterThan(0);
    for (const [file, text] of bilingual) {
      const shape = (language: "en" | "cs") =>
        parseNotes(text, language).blocks.map((b) => (b.kind === "list" ? `list ${b.items.length}` : b.kind));
      expect([file, shape("cs")]).toEqual([file, shape("en")]);
      // The app reads this many characters of a release's notes (updater.rs).
      expect(text.length).toBeLessThan(20_000);
    }
  });
});
