import { create } from "zustand";
import { getVersion } from "@tauri-apps/api/app";
import { z } from "zod";
import { call } from "@/lib/ipc";
import { logInfo } from "@/lib/logger";
import { readPersisted, writePersisted } from "@/lib/persist";
import { hadStoredSettings } from "@/features/settings/settings";
import type { Language } from "@/i18n";
import type { ReleaseNote } from "./updates";

const STORAGE_KEY = "last-seen-version";
/** How many versions the dialog tells about when several were skipped. */
const MAX_VERSIONS = 3;

function parts(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Negative, zero or positive like a sort comparison; null when either is not a version. */
export function compareVersions(a: string, b: string): number | null {
  const x = parts(a);
  const y = parts(b);
  if (!x || !y) return null;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The releases after `last` up to `current`, newest first, that have notes; at most `MAX_VERSIONS`. */
export function releasesSince(items: readonly ReleaseNote[], last: string, current: string, max = MAX_VERSIONS): ReleaseNote[] {
  return items
    .filter((r) => r.notes.trim() !== "" && (compareVersions(r.version, last) ?? 0) > 0 && (compareVersions(r.version, current) ?? 1) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0)
    .slice(0, max);
}

/**
 * The dialogs that follow the release notes: the key each remembers itself under, and the release it came with. Null for a theme:
 * those wait for everyone who has seen some dialog already, but a new user's first update skips them too. A new dialog belongs here too.
 */
export const ANNOUNCEMENTS: Readonly<Record<string, string | null>> = {
  "big-picture-intro-seen": "0.6.0",
  "doomsday-welcome": null,
  "twitch-welcome": "0.8.0",
  "multi-drag-tip": "0.8.1",
  "hide-channel-tip": "0.8.2",
  "wrapped-welcome": "0.8.23",
  "discord-welcome": "0.8.24",
  "stargazing-welcome": null,
  "tsushima-welcome": null,
  "metro-welcome": null,
  "thanks-500-welcome": "0.8.30",
  "panels-tip": "0.8.32",
  "partner-welcome": "0.8.33",
  "jump-list-tip": "0.8.34",
  "latency-tip": "0.8.41",
  "open-source-welcome": "0.9.0",
  // A theme with a version: whoever installed 0.9.0 had no SIDEKICK theme yet, so it is news to them too.
  "sidekick-theme-welcome": "0.9.1",
  "supporters-welcome": "0.9.21",
};

/**
 * The announcements that are no news to someone updating from `last`. Only for a first update after installing, when none was seen
 * yet: their app had all of that from the start, the themes included, so only what came after `last` is shown. Anyone else may
 * still have some waiting (opening Wrapped puts the rest off).
 */
export function oldNews(last: string, seen: readonly string[]): string[] {
  if (seen.length > 0) return [];
  return Object.entries(ANNOUNCEMENTS)
    .filter(([, version]) => version === null || (compareVersions(version, last) ?? 1) <= 0)
    .map(([key]) => key);
}

async function skipOldNews(last: string): Promise<void> {
  const keys = Object.keys(ANNOUNCEMENTS);
  const flags = await Promise.all(keys.map((key) => readPersisted(key, z.literal(true))));
  const skipped = oldNews(
    last,
    keys.filter((_, i) => flags[i]),
  );
  await Promise.all(skipped.map((key) => writePersisted(key, true)));
}

/** The headings that open each language's part of the notes. */
const LANGUAGE_HEADINGS: Readonly<Record<string, Language>> = { english: "en", čeština: "cs" };

/** The part of the notes in `language`, else the English one. Notes without language headings (up to 0.8.40) are returned whole. */
function notesIn(text: string, language: Language): string {
  const parts = new Map<Language, string[]>();
  let lines: string[] | undefined;
  for (const line of text.split("\n")) {
    const heading = /^# +(.+?)\s*$/.exec(line)?.[1]?.toLowerCase();
    const opens = heading === undefined ? undefined : LANGUAGE_HEADINGS[heading];
    if (opens) parts.set(opens, (lines = []));
    else lines?.push(line);
  }
  return (parts.get(language) ?? parts.get("en"))?.join("\n") ?? text;
}

export type NotesBlock = { kind: "section" | "subsection" | "text"; text: string } | { kind: "list"; items: string[] };

/**
 * A release's notes as written in `release-notes/*.md`, in one language. `# English` and `# Čeština` open the two languages; in each,
 * the first line is the headline, then `## ` is a heading, `### ` a subheading, "- " a list item and anything else text.
 */
export function parseNotes(text: string, language: Language): { headline: string; blocks: NotesBlock[] } {
  const lines = notesIn(text.replace(/\r\n/g, "\n"), language)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const hasHeadline = lines[0] !== undefined && !/^[-*] /.test(lines[0]);
  const headline = hasHeadline ? lines[0]!.replace(/^#+\s*/, "") : "";
  const blocks: NotesBlock[] = [];
  for (const line of hasHeadline ? lines.slice(1) : lines) {
    const last = blocks[blocks.length - 1];
    if (/^[-*] /.test(line)) {
      const item = line.replace(/^[-*] /, "");
      if (last?.kind === "list") last.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
    } else if (/^#{3,} /.test(line)) blocks.push({ kind: "subsection", text: line.replace(/^#+ /, "") });
    else if (/^#{1,2} /.test(line)) blocks.push({ kind: "section", text: line.replace(/^#+ /, "") });
    else blocks.push({ kind: "text", text: line });
  }
  return { headline, blocks };
}

interface WhatsNewState {
  /** Set while the dialog is open. */
  releases: ReleaseNote[] | null;
  version: string | null;
}

export const useWhatsNew = create<WhatsNewState>(() => ({ releases: null, version: null }));

export function closeWhatsNew(): void {
  const { version } = useWhatsNew.getState();
  useWhatsNew.setState({ releases: null });
  if (version) {
    void writePersisted(STORAGE_KEY, version).catch(() => undefined);
    // After an update: the announcement of SideKick Supporters once, the SIDEKICK theme's announcement once, the open-source announcement and thanks for 1000 users once, the tip on the latency once (not on Linux), the tip on the taskbar menu once (Windows), the SideKick Partners announcement once, the tip on panels once, the thanks for 500 users once, the Metro 2039 announcement once, the Ghost of Tsushima announcement once, the invite to the SideKick Discord once, the SideKick Wrapped announcement once, the tip on hiding a channel once, the Twitch announcement once, then the Doomsday one once, the night sky one once, then the offer
    // to try Big Picture, once.
    void import("./SupportersWelcome").then((m) => m.offerSupportersWelcome());
  }
  // The preview ends with the notes: someone who has seen the announcements gets nothing after them either. Themes have their own
  // previews in the theme picker.
}

/** Opens the dialog with made-up notes, to see how it looks. Remembers nothing. */
export function previewWhatsNew(): void {
  useWhatsNew.setState({
    version: null,
    releases: [
      {
        version: "9.9.9",
        date: null,
        notes:
          "# English\nA preview of the release notes.\n\n## New\nA short introduction.\n### A part of it\n- **A new thing** you can try with `/command`\n- Another change, with a longer description that goes on to show how a line wraps in the dialog\n## Fixes\n- A fix\n" +
          "# Čeština\nUkázka poznámek k vydání.\n\n## Novinky\nKrátký úvod.\n### Jedna její část\n- **Nová věc**, kterou můžeš vyzkoušet přes `/command`\n- Další změna s delším popisem, aby bylo vidět, jak se řádek v okně zalomí\n## Opravy\n- Oprava",
      },
      { version: "9.9.8", date: null, notes: "The one before.\n\n- A smaller change\n- Another fix" },
    ],
  });
}

let checked = false;

/**
 * After an update, the first start opens a dialog with what changed. A new install, or the same version as last time, opens
 * nothing. If the notes cannot be fetched (offline) it asks again at the next start.
 */
export async function checkWhatsNew(): Promise<void> {
  if (checked) return;
  checked = true;
  try {
    const current = await getVersion();
    const last = await readPersisted(STORAGE_KEY, z.string());
    // No marker: a fresh install, or an update from a version that did not keep one (settings are saved then). Only the latter is told.
    if (last === undefined && !hadStoredSettings) {
      await writePersisted(STORAGE_KEY, current);
      return;
    }
    if (last !== undefined && (compareVersions(current, last) ?? 0) <= 0) {
      if (current !== last) await writePersisted(STORAGE_KEY, current);
      return;
    }
    if (last !== undefined) await skipOldNews(last);
    const items = await call<ReleaseNote[]>("update_history");
    const releases = releasesSince(items, last ?? "0.0.0", current, last === undefined ? 1 : MAX_VERSIONS);
    logInfo(`whats new: ${last ?? "unknown"} -> ${current}, ${releases.length} release(s) with notes`);
    if (releases.length === 0) {
      await writePersisted(STORAGE_KEY, current);
      return;
    }
    // The new theme opens the update, ahead of the notes that would give it away.
    const { openUpdateWithMetro } = await import("./MetroWelcome");
    void openUpdateWithMetro(() => useWhatsNew.setState({ releases, version: current }));
  } catch (error) {
    logInfo(`whats new: skipped (${error instanceof Error ? error.message : String(error)})`);
  }
}
