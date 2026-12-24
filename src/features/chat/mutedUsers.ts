import { useEffect } from "react";
import { create } from "zustand";
import { useKickSession } from "@/features/auth/kickSession";
import { useSession } from "@/features/auth/session";
import { describeError } from "@/kick/errors";
import type { Platform } from "@/lib/channelKey";
import { logInfo } from "@/lib/logger";
import { getMutedUsers, muteUser, unmuteUser, type MutedUser } from "@/kick/unofficial/silencedUsers";

/**
 * The accounts the viewer muted on kick.com (one list for the whole account). Their messages are left out
 * of every chat; the list is loaded once the website session is connected and edited here and on kick.com alike.
 */
interface MutedState {
  users: readonly MutedUser[];
  loaded: boolean;
}

export const useMutedUsers = create<MutedState>(() => ({ users: [], loaded: false }));

let loading = false;

async function load(): Promise<void> {
  if (loading) return;
  loading = true;
  try {
    const users = await getMutedUsers();
    useMutedUsers.setState({ users, loaded: true });
    logInfo(`muted users: ${users.length}`);
  } catch (error) {
    logInfo(`muted users: could not load: ${describeError(error)}`);
  } finally {
    loading = false;
  }
}

/** Loads the list once the website session is there, and clears it when the session ends. */
export function useMutedUsersLoader(): void {
  const connected = useKickSession((s) => s.status === "connected");
  const loaded = useMutedUsers((s) => s.loaded);
  useEffect(() => {
    if (connected && !loaded) void load();
    if (!connected && loaded) useMutedUsers.setState({ users: [], loaded: false });
  }, [connected, loaded]);
}

/** Mutes at once and tells Kick; if Kick refuses, the list goes back and the error is thrown. */
export async function muteAccount(user: MutedUser): Promise<void> {
  const before = useMutedUsers.getState().users;
  if (before.some((u) => u.id === user.id)) return;
  useMutedUsers.setState({ users: [...before, user] });
  try {
    await muteUser(user.id);
    logInfo(`muted ${user.username}`);
  } catch (error) {
    useMutedUsers.setState({ users: before });
    throw error;
  }
}

/** Mutes a chatter from the keyboard; false when that cannot be done (not a Kick account, no website session, or it is the viewer themselves). */
export function muteChatter(user: MutedUser, platform: Platform): boolean {
  // The list is Kick's: a Twitch user's id there is somebody else.
  if (platform !== "kick") return false;
  if (useKickSession.getState().status !== "connected") return false;
  if (useSession.getState().user?.name?.toLowerCase() === user.username.toLowerCase()) return false;
  void muteAccount(user).catch((error: unknown) => logInfo(`mute failed: ${describeError(error)}`));
  return true;
}

export async function unmuteAccount(user: MutedUser): Promise<void> {
  const before = useMutedUsers.getState().users;
  useMutedUsers.setState({ users: before.filter((u) => u.id !== user.id) });
  try {
    await unmuteUser(user.id);
    logInfo(`unmuted ${user.username}`);
  } catch (error) {
    useMutedUsers.setState({ users: before });
    throw error;
  }
}

/** The ids of the muted accounts; a stable string, so effects depending on it run on real changes only. */
export function mutedIdsKey(users: readonly MutedUser[]): string {
  return users
    .map((u) => u.id)
    .sort((a, b) => a - b)
    .join(",");
}
