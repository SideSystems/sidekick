import type { LiveStream } from "@/kick/types";
import type { Partner } from "./partners";

export interface StagePartner {
  partner: Partner;
  /** Null while they don't stream. */
  stream: LiveStream | null;
  avatarUrl: string | null;
}

/** All partners: the live ones first, most watched at the top, then the rest by name. */
export function stageOrder(
  partners: readonly Partner[],
  streams: readonly LiveStream[],
  avatars?: ReadonlyMap<number, string | null>,
): StagePartner[] {
  const live = new Map(streams.map((s) => [s.userId, s]));
  return partners
    .map((partner) => {
      const stream = live.get(partner.kickUserId) ?? null;
      return { partner, stream, avatarUrl: stream?.avatarUrl ?? avatars?.get(partner.kickUserId) ?? null };
    })
    .sort((a, b) => (b.stream?.viewers ?? -1) - (a.stream?.viewers ?? -1) || a.partner.name.localeCompare(b.partner.name));
}

const ON_STAGE = 3;

/** Who the top of the Partners page shows: the three most watched live ones, or the first three partners when nobody streams. */
export function onStage(people: readonly StagePartner[]): StagePartner[] {
  const live = people.filter((p) => p.stream);
  return (live.length > 0 ? live : people).slice(0, ON_STAGE);
}
