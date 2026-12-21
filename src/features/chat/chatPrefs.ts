import { z } from "zod";
import { create } from "zustand";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";

/** Friends (marked in chat) and saved copypastas. Personal data, kept on this device. */
const CopypastaSchema = z.object({
  id: z.string(),
  title: z.string().max(60),
  text: z.string().min(1).max(500),
  /** Pinned ones show as chips above the composer. */
  pinned: z.boolean(),
});

const MAX_COPYPASTAS = 100;

const FriendInfoSchema = z.object({
  /** Shown instead of the name in chat (the real name follows in grey). */
  nickname: z.string().max(25),
  /** Your own note, shown on hover. */
  note: z.string().max(300),
});

const ScheduledSchema = z.object({
  id: z.string(),
  text: z.string().min(1).max(500),
  /** Minutes between sends; divides a day so slots line up with the clock. */
  every: z.number().int().positive(),
  /** Minute the slots start at: every 60 with offset 30 sends at 12:30, 13:30, … */
  offset: z.number().int().nonnegative(),
  /** Channel slug (lowercase) it's sent in. */
  channel: z.string().regex(/^[\w-]{1,40}$/),
  enabled: z.boolean(),
  /** Created or last edited; slots before this never fire. */
  updatedAt: z.number(),
});

const PrefsSchema = z.object({
  /** Lowercased usernames. */
  friends: z.array(z.string().max(40)).max(500),
  /** Keyed by lowercased username. */
  friendInfo: z.record(z.string(), FriendInfoSchema).default({}),
  copypastas: z.array(CopypastaSchema).max(MAX_COPYPASTAS),
  scheduled: z.array(ScheduledSchema).max(50).default([]),
  /** Bot commands starred in the commands list, by channel slug (lowercase). */
  favoriteCommands: z.record(z.string(), z.array(z.string().max(60)).max(50)).default({}),
});

export type FriendInfo = z.infer<typeof FriendInfoSchema>;
export type ScheduledMessage = z.infer<typeof ScheduledSchema>;

export type Copypasta = z.infer<typeof CopypastaSchema>;
type ChatPrefs = z.infer<typeof PrefsSchema>;

const STORAGE_KEY = "chat-prefs";

export const useChatPrefs = create<ChatPrefs>(() => ({ friends: [], friendInfo: {}, copypastas: [], scheduled: [], favoriteCommands: {} }));

export async function loadChatPrefs(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, PrefsSchema).catch(() => undefined);
  if (stored) useChatPrefs.setState(stored);
  followPersisted(STORAGE_KEY, PrefsSchema, (prefs) => useChatPrefs.setState(prefs));
}

function update(next: Partial<ChatPrefs>): void {
  useChatPrefs.setState(next);
  void writePersisted(STORAGE_KEY, useChatPrefs.getState());
}

export function isFriend(friends: readonly string[], username: string): boolean {
  return friends.includes(username.toLowerCase());
}

export function toggleFriend(username: string): void {
  const name = username.toLowerCase();
  const { friends } = useChatPrefs.getState();
  update({ friends: friends.includes(name) ? friends.filter((f) => f !== name) : [...friends, name] });
}

export function setFriendInfo(username: string, info: FriendInfo): void {
  const name = username.toLowerCase();
  const { friendInfo } = useChatPrefs.getState();
  const next = { nickname: info.nickname.trim().slice(0, 25), note: info.note.trim().slice(0, 300) };
  const rest = Object.fromEntries(Object.entries(friendInfo).filter(([key]) => key !== name));
  update({ friendInfo: next.nickname || next.note ? { ...rest, [name]: next } : rest });
}

/** Stars or unstars a bot command (by name) in a channel's commands list. */
export function toggleFavoriteCommand(slug: string, name: string): void {
  const key = slug.toLowerCase();
  const { favoriteCommands } = useChatPrefs.getState();
  const have = favoriteCommands[key] ?? [];
  const next = have.includes(name) ? have.filter((n) => n !== name) : [...have, name].slice(-50);
  update({ favoriteCommands: { ...favoriteCommands, [key]: next } });
}

export function saveScheduled(message: Omit<ScheduledMessage, "id" | "updatedAt"> & { id?: string }): void {
  const { scheduled } = useChatPrefs.getState();
  const entry: ScheduledMessage = {
    ...message,
    id: message.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    text: message.text.trim().slice(0, 500),
    channel: message.channel.toLowerCase(),
    updatedAt: Date.now(),
  };
  if (!entry.text) return;
  const exists = scheduled.some((m) => m.id === entry.id);
  update({ scheduled: exists ? scheduled.map((m) => (m.id === entry.id ? entry : m)) : [...scheduled, entry] });
}

export function deleteScheduled(id: string): void {
  update({ scheduled: useChatPrefs.getState().scheduled.filter((m) => m.id !== id) });
}

export function saveCopypasta(input: { id?: string; title: string; text: string; pinned: boolean }): void {
  const { copypastas } = useChatPrefs.getState();
  const entry: Copypasta = {
    id: input.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim().slice(0, 60),
    text: input.text.trim().slice(0, 500),
    pinned: input.pinned,
  };
  if (!entry.text) return;
  const exists = copypastas.some((c) => c.id === entry.id);
  update({ copypastas: exists ? copypastas.map((c) => (c.id === entry.id ? entry : c)) : [...copypastas, entry] });
}

export function deleteCopypasta(id: string): void {
  update({ copypastas: useChatPrefs.getState().copypastas.filter((c) => c.id !== id) });
}

/** Puts the copypastas in the order of `ids`; any not named keep their place at the end. */
export function reorderCopypastas(ids: readonly string[]): void {
  const { copypastas } = useChatPrefs.getState();
  const byId = new Map(copypastas.map((c) => [c.id, c]));
  const ordered = ids.flatMap((id) => byId.get(id) ?? []);
  update({ copypastas: [...ordered, ...copypastas.filter((c) => !ids.includes(c.id))] });
}

export function exportCopypastas(): string {
  return JSON.stringify(
    { copypastas: useChatPrefs.getState().copypastas.map(({ title, text, pinned }) => ({ title, text, pinned })) },
    null,
    2,
  );
}

/** Adds the copypastas of an export (ones with a text already saved are skipped). Returns how many were added, or null if it is not an export. */
export function importCopypastas(json: string): number | null {
  const parsed = z.object({ copypastas: z.array(CopypastaSchema.omit({ id: true })) }).safeParse(safeJson(json));
  if (!parsed.success) return null;
  const have = new Set(useChatPrefs.getState().copypastas.map((c) => c.text));
  let added = 0;
  for (const pasta of parsed.data.copypastas) {
    if (have.has(pasta.text.trim()) || useChatPrefs.getState().copypastas.length >= MAX_COPYPASTAS) continue;
    saveCopypasta(pasta);
    have.add(pasta.text.trim());
    added += 1;
  }
  return added;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** `{channel}` and `{user}` in a copypasta: the open channel's name and the signed-in viewer's. Anything else stays as written. */
export function expandCopypasta(text: string, vars: { channel: string | null; user: string | null }): string {
  return text.replace(
    /\{(channel|user)\}/gi,
    (match, name: string) => (name.toLowerCase() === "channel" ? vars.channel : vars.user) ?? match,
  );
}
