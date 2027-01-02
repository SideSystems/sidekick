/**
 * SideKick Partners: streamers who support SideKick, approved on the SideKick server (server/api/partners). The list is kept in
 * this store and on disk, so the badge, the Home row and the partners' songs show right at start, before the server answers.
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { followPersisted, readPersisted, writePersisted } from "@/lib/persist";
import { useSession } from "@/features/auth/session";

const STORAGE_KEY = "partners";
const REFRESH_MS = 10 * 60_000;
const DISCORD_ID = /^\d{17,20}$/;

export const PartnerSchema = z.object({
  kickUserId: z.number(),
  slug: z.string().min(1),
  name: z.string(),
  discordId: z.string().nullable(),
  badgeHidden: z.boolean().optional(),
  /** Spotify outside the partner's own blocks, and the Blerp button under the chat; an older server sends none of these. */
  spotifyHidden: z.boolean().optional(),
  blerpHidden: z.boolean().optional(),
  /** From `blerp.com/x/<name>`; null guesses it from the channel's name. */
  blerpName: z.string().nullable().optional(),
});
export type Partner = z.infer<typeof PartnerSchema>;
const PartnersSchema = z.array(PartnerSchema);

export type PartnerStatus = "pending" | "approved" | "rejected" | "revoked";
/** Where the streamer stands: a headline and a line under it. */
export const PARTNER_STATUS: Record<PartnerStatus | "none", [string, string]> = {
  none: ["Become a SideKick Partner", "Apply in a minute, step by step. Every application is approved by hand."],
  pending: ["Your application is waiting", "Every application is approved by hand. You'll see the result here."],
  approved: ["You are a SideKick Partner", "Thank you for supporting SideKick."],
  rejected: ["Your application was not approved", "You can apply again any time."],
  revoked: ["Your partnership has ended", "You can apply again any time."],
};

/** A channel the user may edit for its partner. */
export interface EditableChannel {
  kickUserId: number;
  slug: string;
  name: string;
  avatarUrl: string | null;
}

export interface PartnerMe {
  /** Missing from an older server, as is `editorOf`. */
  kickUserId?: number;
  editorOf?: EditableChannel[];
  /** The user's own channel; also missing from an older server. */
  channel?: EditableChannel;
  status: PartnerStatus | null;
  discordId: string | null;
  isAdmin: boolean;
  pendingCount: number;
  /** For Sign in with Discord; null (or missing from an older server) hides it. */
  discordClientId?: string | null;
}

interface PartnerState {
  /** Keyed by the lower-case channel slug. */
  bySlug: ReadonlyMap<string, Partner>;
  /** Keyed by Kick user id, for O(1) chat badge lookups. */
  byUserId: ReadonlyMap<number, Partner>;
  partners: readonly Partner[];
  /** The signed-in user's own status as last loaded, for code outside React (the announcement). */
  me: PartnerMe | null;
}

export const usePartnerStore = create<PartnerState>(() => ({ bySlug: new Map(), byUserId: new Map(), partners: [], me: null }));

function apply(list: readonly Partner[]): void {
  usePartnerStore.setState({
    partners: list,
    bySlug: new Map(list.map((p) => [p.slug.toLowerCase(), p])),
    byUserId: new Map(list.map((p) => [p.kickUserId, p])),
  });
}

export function setPartners(list: readonly Partner[]): void {
  apply(list);
  void writePersisted(STORAGE_KEY, list).catch(() => {});
}

/** Optimistically updates whether a partner's own SideKick Partner chat badge is hidden. */
export function setPartnerBadgeHiddenLocal(kickUserId: number, badgeHidden: boolean): void {
  const { partners } = usePartnerStore.getState();
  if (!partners.some((p) => p.kickUserId === kickUserId)) return;
  setPartners(partners.map((p) => (p.kickUserId === kickUserId ? { ...p, badgeHidden } : p)));
}

/** Shows a partner's new switches at once to the person who published them; the list from the server brings them later. */
export function setPartnerSwitchesLocal(kickUserId: number, switches: Partial<PartnerSwitches>): void {
  const { partners } = usePartnerStore.getState();
  if (partners.some((p) => p.kickUserId === kickUserId))
    setPartners(partners.map((p) => (p.kickUserId === kickUserId ? { ...p, ...switches } : p)));
}

export function isPartner(slug: string): boolean {
  return usePartnerStore.getState().bySlug.has(slug.toLowerCase());
}

export function useIsPartner(slug: string): boolean {
  return usePartnerStore((s) => s.bySlug.has(slug.toLowerCase()));
}

export function useIsPartnerById(kickUserId: number): boolean {
  return usePartnerStore((s) => s.byUserId.has(kickUserId));
}

function validDiscordId(partner: Partner | undefined): string | null {
  const id = partner?.discordId;
  return id && DISCORD_ID.test(id) ? id : null;
}

/** The Discord ID to read a partner's Spotify from, or null. */
export function partnerDiscordId(slug: string): string | null {
  return validDiscordId(usePartnerStore.getState().bySlug.get(slug.toLowerCase()));
}

export function usePartnerDiscordId(slug: string): string | null {
  return usePartnerStore((s) => validDiscordId(s.bySlug.get(slug.toLowerCase())));
}

/** What the partner turned off outside their own blocks; nothing for a channel that is no partner's. */
export interface PartnerSwitches {
  spotifyHidden: boolean;
  blerpHidden: boolean;
  blerpName: string | null;
}

const switchesOf = (partner: Partner | undefined): PartnerSwitches => ({
  spotifyHidden: partner?.spotifyHidden ?? false,
  blerpHidden: partner?.blerpHidden ?? false,
  blerpName: partner?.blerpName ?? null,
});

export function partnerSwitches(slug: string): PartnerSwitches {
  return switchesOf(usePartnerStore.getState().bySlug.get(slug.toLowerCase()));
}

export function usePartnerSwitches(slug: string): PartnerSwitches {
  return switchesOf(usePartnerStore((s) => s.bySlug.get(slug.toLowerCase())));
}

let followingPartners = false;

/** Loads the list from disk, keeps it synced across windows and refreshes from the server. */
export function usePartnersSync(): void {
  useEffect(() => {
    void readPersisted(STORAGE_KEY, PartnersSchema)
      .then((stored) => {
        // The server may have answered first: keep its fresher list.
        if (stored && usePartnerStore.getState().partners.length === 0) apply(stored);
      })
      .catch(() => {});
    if (!followingPartners) {
      followingPartners = true;
      followPersisted(STORAGE_KEY, PartnersSchema, apply);
    }
  }, []);
  const query = useQuery({
    queryKey: ["partners"],
    queryFn: async () => PartnersSchema.parse(await call<unknown>("partners_list")),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });
  useEffect(() => {
    if (query.data) setPartners(query.data);
  }, [query.data]);
}

/** The same outside React. `listed` is the user in the public list, which a new partner reaches later than `me`. */
export function editableChannels(
  { data: me, isError }: { data: PartnerMe | undefined; isError: boolean },
  listed: Partner | undefined,
): EditableChannel[] | undefined {
  // A later question that failed changes nothing about the last answer.
  if (!me) return isError ? [] : undefined;
  const own = me.channel ?? (listed && { kickUserId: listed.kickUserId, slug: listed.slug, name: listed.name, avatarUrl: null });
  return [...(own && me.status === "approved" ? [own] : []), ...(me.editorOf ?? [])];
}

/** The channels the signed-in user may edit, their own first; undefined while that is not known. */
export function useEditableChannels(): EditableChannel[] | undefined {
  const me = usePartnerMe();
  const signedOut = useSession((s) => s.phase === "signed_out");
  const ownId = me.data?.kickUserId;
  const listed = usePartnerStore((s) => (ownId === undefined ? undefined : s.byUserId.get(ownId)));
  return signedOut ? [] : editableChannels(me, listed);
}

/** The signed-in user's own partner status, whether they are an admin and how many applications wait. */
export function usePartnerMe() {
  const signedIn = useSession((s) => s.phase === "signed_in");
  const userId = useSession((s) => s.user?.id);
  return useQuery({
    // Another account must not get the channels of the one before.
    queryKey: ["partner-me", userId],
    queryFn: async () => {
      const me = await call<PartnerMe>("partners_me");
      usePartnerStore.setState({ me });
      return me;
    },
    enabled: signedIn,
    staleTime: REFRESH_MS,
    // The admin for the count of applications (the dot), an applicant to notice the approval; nobody else needs it fresh.
    refetchInterval: (query) => (query.state.data?.isAdmin || query.state.data?.status === "pending" ? REFRESH_MS : false),
    refetchOnWindowFocus: (query) => !!(query.state.data?.isAdmin || query.state.data?.status === "pending"),
    retry: false,
  });
}
