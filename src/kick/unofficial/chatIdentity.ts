/**
 * UNDOCUMENTED: the viewer's chat identity in a channel, as kick.com's chat settings edit it
 * (GET and PUT /api/v2/channels/{channel id}/users/{user id}/identity, website session): the badges they may show and the
 * colour of their name. Read from the website's code and a real response; the saved body is the one the website sends.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

/** The colours kick.com offers for a name (no other is accepted). */
export const IDENTITY_COLORS = [
  "#00F1FF",
  "#4CFF75",
  "#55FFC7",
  "#6F87FF",
  "#AAA9FF",
  "#BDFF28",
  "#E26EFF",
  "#E4D88F",
  "#E5FFAB",
  "#FEA0CF",
  "#FF2C56",
  "#FF4117",
  "#FF55B3",
  "#FFA600",
  "#FFAE76",
  "#FFFFFF",
] as const;

/** At most this many badges of each section show next to a name. */
export const MAX_BADGES_PER_SECTION = 4;

/** Badges of the old kind (a type, no picture) that are not tied to the channel. */
const GLOBAL_TYPES = new Set(["trainwreckstv", "staff", "sidekick", "verified", "bot"]);

const BadgeV1 = z.object({ type: z.string(), text: z.string().nullish(), active: z.boolean().nullish(), sort_order: z.number().nullish() });
const BadgeV2 = z.object({
  name: z.string(),
  badge_type: z.string().nullish(),
  image_url: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  selected: z.boolean().nullish(),
  sort_order: z.number().nullish(),
});
const ResponseSchema = z.object({
  data: z.object({
    identity: z.object({ color: z.string().nullish(), badges: z.array(BadgeV1).nullish(), badges_v2: z.array(BadgeV2).nullish() }),
  }),
});

export type BadgeSection = "global" | "channel";

/** One badge the viewer may show or hide. */
export interface IdentityBadge {
  /** Unique across both kinds. */
  key: string;
  /** "type" is the old kind (the website draws it itself), "picture" the newer one with an image. */
  kind: "type" | "picture";
  /** The type of an old badge, or the name of a picture badge: what is sent back. */
  id: string;
  label: string;
  imageUrl: string | null;
  section: BadgeSection;
  selected: boolean;
  sortOrder: number;
}

export interface ChatIdentity {
  /** "" for no colour. */
  color: string;
  badges: IdentityBadge[];
}

function titleCase(word: string): string {
  return word.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function pictureImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

export function parseIdentity(raw: unknown): ChatIdentity {
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("The chat identity returned an unexpected shape"));
  const { color, badges, badges_v2 } = parsed.data.data.identity;
  const typed = (badges ?? []).map((b): IdentityBadge => ({
    key: `type:${b.type}`,
    kind: "type",
    id: b.type,
    label: b.text?.trim() || titleCase(b.type),
    imageUrl: null,
    section: GLOBAL_TYPES.has(b.type) ? "global" : "channel",
    selected: b.active ?? false,
    sortOrder: b.sort_order ?? 0,
  }));
  const pictures = (badges_v2 ?? []).map((b): IdentityBadge => {
    const level = typeof b.metadata?.level === "number" ? ` ${b.metadata.level}` : "";
    return {
      key: `picture:${b.name}`,
      kind: "picture",
      id: b.name,
      label: `${titleCase(b.name)}${level}`,
      imageUrl: pictureImage(b.image_url),
      section: b.badge_type === "channel" ? "channel" : "global",
      selected: b.selected ?? false,
      sortOrder: b.sort_order ?? 0,
    };
  });
  return { color: color ?? "", badges: [...typed, ...pictures].sort((a, b) => a.sortOrder - b.sortOrder) };
}

/** How many badges of the section are on. */
export function selectedCount(badges: readonly IdentityBadge[], section: BadgeSection): number {
  return badges.filter((b) => b.section === section && b.selected).length;
}

/** Switches a badge on or off. Kick shows 4 per section at most, so a fifth stays off (the same list is returned). */
export function toggleBadge(identity: ChatIdentity, key: string): ChatIdentity {
  const badge = identity.badges.find((b) => b.key === key);
  if (!badge) return identity;
  if (!badge.selected && selectedCount(identity.badges, badge.section) >= MAX_BADGES_PER_SECTION) return identity;
  return { ...identity, badges: identity.badges.map((b) => (b.key === key ? { ...b, selected: !b.selected } : b)) };
}

export function withColor(identity: ChatIdentity, color: string): ChatIdentity {
  return { ...identity, color };
}

/** What the website saves. */
export function identityPayload(identity: ChatIdentity) {
  return {
    badges: identity.badges.filter((b) => b.kind === "type" && b.selected).map((b) => b.id),
    badges_v2: identity.badges.filter((b) => b.kind === "picture" && b.selected).map((b) => ({ name: b.id })),
    color: identity.color,
  };
}

const path = (channelId: number, userId: number) => `/api/v2/channels/${channelId}/users/${userId}/identity`;

export async function getChatIdentity(channelId: number, userId: number): Promise<ChatIdentity> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: path(channelId, userId), query: [], body: null, auth: "user" },
  });
  return parseIdentity(raw);
}

export async function saveChatIdentity(channelId: number, userId: number, identity: ChatIdentity): Promise<void> {
  await call("kick_request", {
    request: { api: "web", method: "PUT", path: path(channelId, userId), query: [], body: identityPayload(identity), auth: "user" },
  });
}
