import { z } from "zod";
import { create } from "zustand";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";

/**
 * What this app did to a chatter (timeouts, bans, unbans), kept on this device. Kick has no log of past punishments to read,
 * so the card's history is this list plus the ban that is in force now.
 */
const EntrySchema = z.object({
  /** Lowercase channel slug. */
  slug: z.string().max(40),
  userId: z.number(),
  kind: z.enum(["timeout", "ban", "unban"]),
  /** Length of a timeout. */
  minutes: z.number().optional(),
  reason: z.string().max(200).optional(),
  /** Who did it: the signed-in account. */
  by: z.string().max(40).optional(),
  at: z.number(),
});

export type PunishmentEntry = z.infer<typeof EntrySchema>;

const LogSchema = z.object({ entries: z.array(EntrySchema).max(1000) });
const STORAGE_KEY = "punishment-log";
const MAX_ENTRIES = 1000;

export const usePunishmentLog = create<{ entries: PunishmentEntry[] }>(() => ({ entries: [] }));

export async function loadPunishmentLog(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, LogSchema).catch(() => undefined);
  if (stored) usePunishmentLog.setState(stored);
  followPersisted(STORAGE_KEY, LogSchema, (log) => usePunishmentLog.setState(log));
}

/** Adds an entry, newest last; the oldest go when the list is full. */
export function recordPunishment(entry: Omit<PunishmentEntry, "at" | "slug"> & { slug: string; at?: number }): void {
  const next: PunishmentEntry = { ...entry, slug: entry.slug.toLowerCase(), at: entry.at ?? Date.now() };
  const entries = [...usePunishmentLog.getState().entries, next].slice(-MAX_ENTRIES);
  usePunishmentLog.setState({ entries });
  void writePersisted(STORAGE_KEY, { entries });
}

/** One chatter's entries in one channel, newest first. */
export function punishmentsOf(entries: readonly PunishmentEntry[], slug: string, userId: number): PunishmentEntry[] {
  const lower = slug.toLowerCase();
  return entries.filter((e) => e.slug === lower && e.userId === userId).sort((a, b) => b.at - a.at);
}
