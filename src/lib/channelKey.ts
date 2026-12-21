/**
 * A channel's key, used wherever a channel is stored or compared: Kick keeps the bare slug (so data saved before Twitch stays valid),
 * other platforms are prefixed, as in `twitch:xqc`.
 */
export type Platform = "kick" | "twitch";

const KICK_SLUG = /^[\w-]{1,40}$/;
const TWITCH_LOGIN = /^[a-z0-9_]{1,25}$/;
const TWITCH_PREFIX = "twitch:";

export function channelKey(platform: Platform, slug: string): string {
  const name = slug.toLowerCase();
  return platform === "kick" ? name : TWITCH_PREFIX + name;
}

/** The key of anything that names a channel (a follow, an identity, a live stream); no `platform` is Kick. */
export function keyOf(channel: { slug: string; platform?: Platform }): string {
  return channelKey(channel.platform ?? "kick", channel.slug);
}

export function parseChannelKey(key: string): { platform: Platform; slug: string } {
  return key.startsWith(TWITCH_PREFIX) ? { platform: "twitch", slug: key.slice(TWITCH_PREFIX.length) } : { platform: "kick", slug: key };
}

export function isChannelKey(key: string): boolean {
  const { platform, slug } = parseChannelKey(key);
  return platform === "twitch" ? TWITCH_LOGIN.test(slug) : KICK_SLUG.test(slug);
}

/** A Kick channel (the only kind the Kick data hooks fetch); false for an empty key and other platforms. */
export function isKickKey(key: string): boolean {
  return key !== "" && parseChannelKey(key).platform === "kick";
}

export function isTwitchLogin(login: string): boolean {
  return TWITCH_LOGIN.test(login);
}

/** The in-app route of the channel's page. */
export function channelHref(key: string): string {
  const { platform, slug } = parseChannelKey(key);
  return platform === "twitch" ? `/t/${slug}` : `/c/${slug}`;
}
