/**
 * SideKick chat badges: Dev, Staff, Community Manager (from `/api/badges`, cached on disk) and Partner (derived directly from
 * `usePartnerStore`, so approved partners get their chat badge automatically without duplicate server entries).
 */
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { setPartnerBadgeHiddenLocal, usePartnerStore } from "@/features/partners/partners";
import { useSession } from "@/features/auth/session";
import { updateSettings, useSettings } from "@/features/settings/settings";

const STORAGE_KEY = "sidekick_badges";
const REFRESH_MS = 10 * 60_000;

export type SideKickBadgePlatform = "kick" | "twitch";
export type SideKickStaffRole = "dev" | "staff" | "cm";
export type SideKickBadgeRole = SideKickStaffRole | "partner";

export const SideKickBadgeEntrySchema = z.object({
  platform: z.enum(["kick", "twitch"]),
  userId: z.string().min(1),
  username: z.string().nullable().optional().default(null),
  role: z.enum(["dev", "staff", "cm"]),
  label: z.string().nullable().optional().default(null),
  hidden: z.boolean().optional().default(false),
});
export type SideKickBadgeEntry = z.infer<typeof SideKickBadgeEntrySchema>;
const SideKickBadgesSchema = z.array(SideKickBadgeEntrySchema);

export interface ResolvedSideKickBadge {
  role: SideKickBadgeRole;
  /** Optional custom role detail from the server (e.g. "Community Manager", "Support"). */
  customLabel: string | null;
}

/** What a badge is drawn and named as: its role, or the owner. */
export type SideKickBadgeLook = SideKickBadgeRole | "owner";

/**
 * The owner is a Dev whose label says "Owner"; only an admin can set a label. Not a role of its own from the server: versions already
 * out read a fixed list of roles, and one they do not know would cost them every badge.
 */
export function sideKickBadgeLook(badge: { role: SideKickBadgeRole; customLabel: string | null }): SideKickBadgeLook {
  return badge.role === "dev" && badge.customLabel?.trim().toLowerCase() === "owner" ? "owner" : badge.role;
}

export interface OwnSideKickBadge extends ResolvedSideKickBadge {
  hidden: boolean;
}

const ROLE_ORDER: Record<SideKickBadgeRole, number> = {
  dev: 0,
  staff: 1,
  cm: 2,
  partner: 3,
};

interface SideKickBadgesState {
  entries: readonly SideKickBadgeEntry[];
  byKey: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
  byUsername: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
}

function indexEntries(entries: readonly SideKickBadgeEntry[]): Pick<SideKickBadgesState, "byKey" | "byUsername"> {
  const byKey = new Map<string, SideKickBadgeEntry[]>();
  const byUsername = new Map<string, SideKickBadgeEntry[]>();
  for (const entry of entries) {
    const idKey = `${entry.platform}:${entry.userId.toLowerCase()}`;
    const list = byKey.get(idKey);
    if (list) list.push(entry);
    else byKey.set(idKey, [entry]);
    if (entry.username) {
      const nameKey = `${entry.platform}:${entry.username.toLowerCase()}`;
      const nameList = byUsername.get(nameKey);
      if (nameList) nameList.push(entry);
      else byUsername.set(nameKey, [entry]);
    }
  }
  return { byKey, byUsername };
}

export const useSideKickBadgesStore = create<SideKickBadgesState>(() => ({
  entries: [],
  byKey: new Map(),
  byUsername: new Map(),
}));

function apply(entries: readonly SideKickBadgeEntry[]): void {
  useSideKickBadgesStore.setState({ entries, ...indexEntries(entries) });
}

export function setSideKickBadges(entries: readonly SideKickBadgeEntry[]): void {
  apply(entries);
  void writePersisted(STORAGE_KEY, entries).catch(() => {});
}

let following = false;

/** Loads cached badges from disk, syncs across windows (Main, SideChat, Popout) and refreshes from `/api/badges`. */
export function useSideKickBadgesSync(): void {
  useEffect(() => {
    void readPersisted(STORAGE_KEY, SideKickBadgesSchema)
      .then((stored) => {
        if (stored && useSideKickBadgesStore.getState().entries.length === 0) apply(stored);
      })
      .catch(() => {});
    if (!following) {
      following = true;
      followPersisted(STORAGE_KEY, SideKickBadgesSchema, apply);
    }
  }, []);
  const query = useQuery({
    queryKey: ["sidekick-badges"],
    queryFn: async () => SideKickBadgesSchema.parse(await call<unknown>("badges_list")),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
  useEffect(() => {
    if (query.data) setSideKickBadges(query.data);
  }, [query.data]);
}

/** Pure resolver for one chatter's visible SideKick badges, sorted Dev → Staff → CM → Partner without duplicates. */
export function resolveSideKickBadges({
  platform,
  userId,
  username,
  byKey,
  byUsername,
  isPartner,
  partnerHidden = false,
  hiddenRoles = [],
}: {
  platform: SideKickBadgePlatform;
  userId?: number | string | null;
  username?: string | null;
  byKey: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
  byUsername: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
  isPartner: boolean;
  partnerHidden?: boolean;
  hiddenRoles?: readonly SideKickBadgeRole[];
}): ResolvedSideKickBadge[] {
  const hiddenSet = new Set(hiddenRoles);
  const seen = new Map<SideKickBadgeRole, string | null>();
  const add = (entries: readonly SideKickBadgeEntry[] | undefined) => {
    if (!entries) return;
    for (const entry of entries) {
      if (entry.hidden || hiddenSet.has(entry.role)) continue;
      if (!seen.has(entry.role)) seen.set(entry.role, entry.label ?? null);
    }
  };
  if (userId !== undefined && userId !== null && userId !== 0 && String(userId).length > 0) {
    add(byKey.get(`${platform}:${String(userId).toLowerCase()}`));
  }
  if (username) {
    add(byUsername.get(`${platform}:${username.toLowerCase()}`));
  }
  if (isPartner && !partnerHidden && !hiddenSet.has("partner")) {
    seen.set("partner", null);
  }
  if (seen.size === 0) return [];
  return [...seen.entries()].map(([role, customLabel]) => ({ role, customLabel })).sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
}

/** Pure resolver for all SideKick badges owned by the signed-in user (including hidden ones, so they can toggle them back on). */
export function resolveOwnSideKickBadges({
  userId,
  username,
  byKey,
  byUsername,
  isPartner,
  partnerHidden = false,
  hiddenRoles = [],
}: {
  userId: number;
  username?: string | null;
  byKey: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
  byUsername: ReadonlyMap<string, readonly SideKickBadgeEntry[]>;
  isPartner: boolean;
  partnerHidden?: boolean;
  hiddenRoles?: readonly SideKickBadgeRole[];
}): OwnSideKickBadge[] {
  const hiddenSet = new Set(hiddenRoles);
  const seen = new Map<SideKickBadgeRole, OwnSideKickBadge>();
  const add = (entries: readonly SideKickBadgeEntry[] | undefined) => {
    if (!entries) return;
    for (const entry of entries) {
      if (!seen.has(entry.role)) {
        seen.set(entry.role, {
          role: entry.role,
          customLabel: entry.label ?? null,
          hidden: Boolean(entry.hidden) || hiddenSet.has(entry.role),
        });
      }
    }
  };
  if (userId > 0) add(byKey.get(`kick:${String(userId)}`));
  if (username) add(byUsername.get(`kick:${username.toLowerCase()}`));
  if (isPartner) {
    seen.set("partner", { role: "partner", customLabel: null, hidden: partnerHidden || hiddenSet.has("partner") });
  }
  return [...seen.values()].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
}

const EMPTY: readonly ResolvedSideKickBadge[] = [];
const EMPTY_OWN: readonly OwnSideKickBadge[] = [];

/** Visible SideKick badges (Dev, Staff, Community Manager, Partner) for one chatter in Kick or Twitch chat. */
export function useSideKickBadgesFor(
  platform: SideKickBadgePlatform,
  userId?: number | string | null,
  username?: string | null,
): readonly ResolvedSideKickBadge[] {
  const byKey = useSideKickBadgesStore((s) => s.byKey);
  const byUsername = useSideKickBadgesStore((s) => s.byUsername);
  const myId = useSession((s) => s.user?.id ?? null);
  const myName = useSession((s) => s.user?.name ?? null);
  const hiddenOwn = useSettings((s) => s.hiddenOwnSidekickBadges);
  const numericId = typeof userId === "number" ? userId : typeof userId === "string" && /^\d+$/.test(userId) ? Number(userId) : 0;
  const partner = usePartnerStore((s) => {
    if (platform !== "kick") return undefined;
    if (numericId > 0) {
      const hit = s.byUserId.get(numericId);
      if (hit) return hit;
    }
    if (username) {
      const lower = username.toLowerCase();
      return s.bySlug.get(lower) ?? s.bySlug.get(lower.replace(/_/g, "-"));
    }
    return undefined;
  });

  const isMe =
    platform === "kick" &&
    ((myId !== null && numericId > 0 && myId === numericId) ||
      (myName !== null && Boolean(username) && myName.toLowerCase() === username!.toLowerCase()));

  return useMemo(() => {
    const resolved = resolveSideKickBadges({
      platform,
      userId,
      username,
      byKey,
      byUsername,
      isPartner: partner !== undefined,
      partnerHidden: Boolean(partner?.badgeHidden),
      hiddenRoles: isMe ? hiddenOwn : undefined,
    });
    return resolved.length === 0 ? EMPTY : resolved;
  }, [platform, userId, username, byKey, byUsername, partner, isMe, hiddenOwn]);
}

/** All SideKick badges owned by the signed-in Kick user, with their current visibility (for Chat Identity settings). */
export function useOwnSideKickBadges(userId: number | null, username?: string | null): readonly OwnSideKickBadge[] {
  const byKey = useSideKickBadgesStore((s) => s.byKey);
  const byUsername = useSideKickBadgesStore((s) => s.byUsername);
  const hiddenOwn = useSettings((s) => s.hiddenOwnSidekickBadges);
  const partner = usePartnerStore((s) => {
    if (!userId) return undefined;
    const hit = s.byUserId.get(userId);
    if (hit) return hit;
    if (username) {
      const lower = username.toLowerCase();
      return s.bySlug.get(lower) ?? s.bySlug.get(lower.replace(/_/g, "-"));
    }
    return undefined;
  });

  return useMemo(() => {
    if (!userId) return EMPTY_OWN;
    const owned = resolveOwnSideKickBadges({
      userId,
      username,
      byKey,
      byUsername,
      isPartner: partner !== undefined,
      partnerHidden: Boolean(partner?.badgeHidden),
      hiddenRoles: hiddenOwn,
    });
    return owned.length === 0 ? EMPTY_OWN : owned;
  }, [userId, username, byKey, byUsername, partner, hiddenOwn]);
}

/**
 * Hides or shows one of the signed-in user's own SideKick chat badges.
 * Updates local settings & stores immediately (synced across Main, SideChat and Popout), then persists to the server
 * so other SideKick users stop seeing hidden badges too.
 */
export async function setOwnSideKickBadgeVisibility(userId: number, role: SideKickBadgeRole, hidden: boolean): Promise<void> {
  const current = useSettings.getState().hiddenOwnSidekickBadges;
  const nextHidden = hidden ? [...new Set([...current, role])] : current.filter((r) => r !== role);
  updateSettings({ hiddenOwnSidekickBadges: nextHidden });

  if (role === "partner") {
    setPartnerBadgeHiddenLocal(userId, hidden);
  } else {
    const idStr = String(userId);
    const { entries } = useSideKickBadgesStore.getState();
    const updated = entries.map((e) => (e.platform === "kick" && e.userId === idStr && e.role === role ? { ...e, hidden } : e));
    setSideKickBadges(updated);
  }

  try {
    await call("badges_set_visibility", { role, hidden });
  } catch {
    // Local preference stays active even offline or before the server migration runs.
  }
}
