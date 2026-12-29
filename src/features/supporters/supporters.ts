/** Who supports SideKick and what they wear: from `/api/supporters/list`, cached on disk and shared between windows. */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { knownLook, type Tier } from "./looks";

const STORAGE_KEY = "sidekick_supporters";
const REFRESH_MS = 10 * 60_000;

const SupporterSchema = z.object({
  kickUserId: z.number().int().positive(),
  twitchLogin: z.string().nullable(),
  tier: z
    .number()
    .int()
    .min(0)
    .max(4)
    .transform((tier) => tier as Tier),
  /** The support ended: a grey heart and nothing else. */
  past: z.boolean(),
  look: z.unknown().transform(knownLook),
  /** The file of their own background, once approved. */
  ownBackground: z.string().nullable().default(null),
  accent: z.boolean(),
  /** The day they first supported, e.g. `2026-03-14`. */
  since: z.iso.date(),
  /** Null unless they show it on their card. */
  number: z.number().nullable().default(null),
  days: z.number().nullable().default(null),
});
export type Supporter = z.infer<typeof SupporterSchema>;

/** One entry this version cannot read costs only that person's look, not everybody's. */
export const SupportersSchema = z.array(z.unknown()).transform((rows) =>
  rows.flatMap((row) => {
    const parsed = SupporterSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  }),
);

interface SupportersState {
  json: string;
  byKickId: ReadonlyMap<number, Supporter>;
  byTwitchLogin: ReadonlyMap<string, Supporter>;
}

export const useSupportersStore = create<SupportersState>(() => ({ json: "[]", byKickId: new Map(), byTwitchLogin: new Map() }));

/** Returns whether the list differs from the one in use; the same list keeps every chat row as it is. */
function apply(list: readonly Supporter[]): boolean {
  const json = JSON.stringify(list);
  if (json === useSupportersStore.getState().json) return false;
  useSupportersStore.setState({
    json,
    byKickId: new Map(list.map((s) => [s.kickUserId, s])),
    byTwitchLogin: new Map(list.flatMap((s) => (s.twitchLogin ? [[s.twitchLogin.toLowerCase(), s]] : []))),
  });
  return true;
}

export function setSupporters(list: readonly Supporter[]): void {
  if (apply(list)) void writePersisted(STORAGE_KEY, list).catch(() => {});
}

/** Loads the list from the server. A failure throws and leaves the list in use as it is. */
export async function refreshSupporters(): Promise<number> {
  const list = SupportersSchema.parse(await call<unknown>("supporters_list"));
  setSupporters(list);
  return list.length;
}

let following = false;

/** Keeps the list current in this window. */
export function useSupportersSync(): void {
  useEffect(() => {
    void readPersisted(STORAGE_KEY, SupportersSchema)
      .then((stored) => {
        if (stored && useSupportersStore.getState().byKickId.size === 0) apply(stored);
      })
      .catch(() => {});
    if (!following) {
      following = true;
      followPersisted(STORAGE_KEY, SupportersSchema, apply);
    }
  }, []);
  useQuery({
    queryKey: ["sidekick-supporters"],
    queryFn: refreshSupporters,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
}

/** Kick people by id only: a name can change hands. Twitch chat gives no id we could compare, so there the login decides. */
export function findSupporter(
  { byKickId, byTwitchLogin }: Pick<SupportersState, "byKickId" | "byTwitchLogin">,
  platform: "kick" | "twitch",
  id: number | null,
  login: string | null,
): Supporter | null {
  if (platform === "kick") return (id !== null && byKickId.get(id)) || null;
  return (login !== null && byTwitchLogin.get(login.toLowerCase())) || null;
}

export function useSupporter(platform: "kick" | "twitch", id: number | null, login: string | null): Supporter | null {
  return useSupportersStore((s) => findSupporter(s, platform, id, login));
}
