import { z } from "zod";

/** A channel's own subscriber badge, shown from `months` of subscription on. */
export interface SubscriberBadge {
  months: number;
  url: string;
}

const Schema = z.object({
  subscriber_badges: z
    .array(z.object({ months: z.number().int().nonnegative(), badge_image: z.object({ src: z.string().nullish() }).nullish() }))
    .nullish(),
});

function safeKickFile(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

/** From the channel lookup; fewest months first. Empty when the channel has none. */
export function parseSubscriberBadges(raw: unknown): SubscriberBadge[] {
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) return [];
  return (parsed.data.subscriber_badges ?? [])
    .flatMap((b) => {
      const url = safeKickFile(b.badge_image?.src);
      return url ? [{ months: b.months, url }] : [];
    })
    .sort((a, b) => a.months - b.months);
}

/**
 * The badge for `months` of subscription, as Kick picks it: the one for the
 * most months not above it. Null below the first one (Kick's default icon).
 */
export function subscriberBadgeFor(months: number, badges: readonly SubscriberBadge[]): string | null {
  let found: string | null = null;
  for (const badge of badges) {
    if (badge.months > months) break;
    found = badge.url;
  }
  return found;
}
