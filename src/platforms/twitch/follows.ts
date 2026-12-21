import { useEffect } from "react";
import { z } from "zod";
import type { ChannelIdentity } from "@/features/library/library";
import { clearTwitchSynced, setTwitchSynced } from "@/features/library/library";
import { getTwitchUsers } from "./live";
import { helix, useTwitchSession } from "./session";

const SYNC_EVERY_MS = 10 * 60_000;
/** A guard against a cursor that never ends: 50 pages of 100. */
const MAX_PAGES = 50;

const PageSchema = z.object({
  data: z.array(z.object({ broadcaster_id: z.string(), broadcaster_login: z.string(), broadcaster_name: z.string() })),
  pagination: z.object({ cursor: z.string().optional() }).optional(),
});

/** The channels the Twitch user follows (Helix), with avatars from GQL where it knows them. */
export async function getTwitchFollows(userId: string): Promise<ChannelIdentity[]> {
  const follows: ChannelIdentity[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query: Array<[string, string]> = [
      ["user_id", userId],
      ["first", "100"],
    ];
    if (after) query.push(["after", after]);
    const { data, pagination } = PageSchema.parse(await helix("/channels/followed", query));
    for (const f of data)
      follows.push({
        slug: f.broadcaster_login,
        userId: Number(f.broadcaster_id),
        name: f.broadcaster_name,
        avatarUrl: null,
        platform: "twitch",
      });
    after = pagination?.cursor;
    if (!after) break;
  }
  const avatars = new Map(
    (await getTwitchUsers(follows.map((f) => f.slug)).catch(() => ({ identities: [] }))).identities.map((i) => [i.slug, i.avatarUrl]),
  );
  return follows.map((f) => ({ ...f, avatarUrl: avatars.get(f.slug) ?? null }));
}

/** Keeps the library's Twitch mirror in step with the account while signed in; drops it when the user signs out. */
export function useTwitchFollowSync(): void {
  const session = useTwitchSession();
  const userId = session.phase === "signed-in" ? session.userId : null;

  useEffect(() => {
    if (!userId) return;
    const sync = () => void getTwitchFollows(userId).then(setTwitchSynced, () => undefined);
    sync();
    const timer = setInterval(sync, SYNC_EVERY_MS);
    return () => clearInterval(timer);
  }, [userId]);

  useEffect(
    () =>
      useTwitchSession.subscribe((now, before) => {
        if (before.phase === "signed-in" && now.phase === "signed-out") clearTwitchSynced();
      }),
    [],
  );
}
