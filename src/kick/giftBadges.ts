/**
 * The gift-box badge of a subscription gifter in chat: Kick draws it in a different colour for each step of how many subs the
 * chatter has gifted (1, 5, 10, 25, 50, then every 50 up to 1000, then every 1000 up to 5000), taken from kick.com's own chat badges.
 */
const TIERS: ReadonlyArray<{ min: number; body: string }> = [
  {
    min: 1,
    body: '<path fill="#53fc18" d="m13.57 6.2 2.05-3.09h-4.5L10 4.8 8.88 3.1h-4.5l2.05 3.1H3.25v3.14h13.5V6.2zm2.1 5.4H4.32v5.29h11.35z"/><path fill="#32970e" d="M15.67 9.35H4.32v2.25h11.35z"/>',
  },
  {
    min: 5,
    body: '<path fill="#2efad1" d="m13.57 6.2 2.05-3.1h-4.5L10 4.8 8.88 3.1h-4.5l2.05 3.1H3.25v3.15h13.5V6.2zm2.1 5.4H4.32v5.3h11.35z"/><path fill="#00a18d" d="M15.67 9.35H4.32v2.25h11.35z"/>',
  },
  {
    min: 10,
    body: '<path fill="#deb2ff" d="m13.57 6.2 2.05-3.1h-4.5L10 4.8 8.88 3.1h-4.5l2.05 3.1H3.25v3.15h13.5V6.2zm2.1 5.4H4.32v5.3h11.35z"/><path fill="#bc66ff" d="M15.67 9.35H4.32v2.25h11.35z"/>',
  },
  {
    min: 25,
    body: '<path fill="#fbcfd8" d="m13.57 6.2 2.05-3.1h-4.5L10 4.8 8.88 3.1h-4.5l2.05 3.1H3.25v3.15h13.5V6.2zm2.1 5.4H4.32v5.3h11.35z"/><path fill="#f2708a" d="M15.67 9.35H4.32v2.25h11.35z"/>',
  },
  {
    min: 50,
    body: '<path fill="#ffd899" d="m13.57 6.2 2.05-3.1h-4.5L10 4.8 8.88 3.1h-4.5l2.05 3.1H3.25v3.15h13.5V6.2zm2.1 5.4H4.32v5.3h11.35z"/><path fill="#ff9d00" d="M15.67 9.35H4.32v2.25h11.35z"/>',
  },
  {
    min: 100,
    body: '<path fill="#ddfed1" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#53fc18" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 150,
    body: '<path fill="#93ebe0" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#00ccb3" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 200,
    body: '<path fill="#b9d6f6" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#72aced" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 250,
    body: '<path fill="#deb2ff" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#bc66ff" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 300,
    body: '<path fill="#fbcfd8" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#f2708a" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 350,
    body: '<path fill="#ffd899" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#ff9d00" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 400,
    body: '<path fill="#53fc18" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#bc66ff" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 450,
    body: '<path fill="#53fc18" d="M17.88 6.63H2.13v10.12h15.75z"/><path fill="#fbc900" d="M7.75 6.63H6.63L4.38 3.25h4.5L10 4.94l1.13-1.69h4.5l-2.26 3.38h-1.12v10.12h-4.5z"/>',
  },
  {
    min: 500,
    body: '<path fill="#ddfed1" d="M17.88 10.56H2.13v7.88h15.75zm0-5.62H2.13V8.3h15.75z"/><path fill="#53fc18" d="M6.63 4.94h1.4V8.3H3.25v2.25h4.78v7.88h3.94v-7.88h4.78V8.31h-4.78V4.94h1.4l2.26-3.38h-4.5L10 3.25 8.88 1.56h-4.5z"/>',
  },
  {
    min: 550,
    body: '<path fill="#93ebe0" d="M17.88 10.56H2.13v7.88h15.75zm0-5.62H2.13V8.3h15.75z"/><path fill="#00ccb3" d="M6.63 4.94h1.4V8.3H3.25v2.25h4.78v7.88h3.94v-7.88h4.78V8.31h-4.78V4.94h1.4l2.26-3.38h-4.5L10 3.25 8.88 1.56h-4.5z"/>',
  },
  {
    min: 600,
    body: '<path fill="#deb2ff" d="M17.88 10.56H2.13v7.88h15.75zm0-5.62H2.13V8.3h15.75z"/><path fill="#bc66ff" d="M6.63 4.94h1.4V8.3H3.25v2.25h4.78v7.88h3.94v-7.88h4.78V8.31h-4.78V4.94h1.4l2.26-3.38h-4.5L10 3.25 8.88 1.56h-4.5z"/>',
  },
  {
    min: 650,
    body: '<path fill="#fbcfd8" d="M17.88 10.56H2.13v7.88h15.75zm0-5.62H2.13V8.3h15.75z"/><path fill="#f2708a" d="M6.63 4.94h1.4V8.3H3.25v2.25h4.78v7.88h3.94v-7.88h4.78V8.31h-4.78V4.94h1.4l2.26-3.38h-4.5L10 3.25 8.88 1.56h-4.5z"/>',
  },
  {
    min: 700,
    body: '<path fill="#ffd899" d="M17.88 10.56H2.13v7.88h15.75zm0-5.62H2.13V8.3h15.75z"/><path fill="#ff9d00" d="M6.63 4.94h1.4V8.3H3.25v2.25h4.78v7.88h3.94v-7.88h4.78V8.31h-4.78V4.94h1.4l2.26-3.38h-4.5L10 3.25 8.88 1.56h-4.5z"/>',
  },
  {
    min: 750,
    body: '<path fill="#53fc18" d="M1 4.38h18v3.37H1zM2.13 10h15.75v9H2.13z"/><path fill="#32970e" d="M17.88 7.75H2.13V10h15.75z"/><path fill="#53fc18" d="M8.88 4.38 10 2.68 8.88 1h-4.5l2.25 3.38z"/><path fill="#bc66ff" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.12 1h4.5z"/>',
  },
  {
    min: 800,
    body: '<path fill="#93ebe0" d="M1 4.38h18v3.37H1zM2.13 10h15.75v9H2.13z"/><path fill="#31d6c2" d="M17.88 7.75H2.13V10h15.75z"/><path fill="#93ebe0" d="M8.88 4.38 10 2.68 8.88 1h-4.5l2.25 3.38z"/><path fill="#f2708a" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.12 1h4.5z"/>',
  },
  {
    min: 850,
    body: '<path fill="#deb2ff" d="M1 4.38h18v3.37H1zM2.13 10h15.75v9H2.13z"/><path fill="#bc66ff" d="M17.88 7.75H2.13V10h15.75z"/><path fill="#deb2ff" d="M8.88 4.38 10 2.68 8.88 1h-4.5l2.25 3.38z"/><path fill="#1475e1" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.12 1h4.5z"/>',
  },
  {
    min: 900,
    body: '<path fill="#f2708a" d="M1 4.38h18v3.37H1zM2.13 10h15.75v9H2.13z"/><path fill="#e9113c" d="M17.88 7.75H2.13V10h15.75z"/><path fill="#f2708a" d="M8.88 4.38 10 2.68 8.88 1h-4.5l2.25 3.38z"/><path fill="#31d6c2" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.12 1h4.5z"/>',
  },
  {
    min: 950,
    body: '<path fill="#ffc466" d="M1 4.38h18v3.37H1zM2.13 10h15.75v9H2.13z"/><path fill="#ff9d00" d="M17.88 7.75H2.13V10h15.75z"/><path fill="#ffc466" d="M8.88 4.38 10 2.68 8.88 1h-4.5l2.25 3.38z"/><path fill="#00ad93" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.12 1h4.5z"/>',
  },
  {
    min: 1000,
    body: '<path fill="#53fc18" d="M1.01 4.38H19v4.5H1.01zm0 6.75H19V19H1.01z"/><path fill="#32970e" d="M17.88 8.88H2.14v2.24h15.74z"/><path fill="#bc66ff" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.13 1h4.5z"/><path fill="#fff" d="m8.88 4.38 1.13-1.7L8.88 1h-4.5l2.25 3.38zM2.7 6.06l-.5-1.03c0-.1-.17-.16-.17-.16L1 4.37l1.03-.49.17-.17.5-1.03.5 1.03q0 .08.16.17l1.04.44-1.04.5q-.17.05-.17.2zM17.88 10l-.33-.69c0-.08-.11-.1-.11-.1l-.69-.34.69-.32.11-.11.33-.69.32.69s.05.08.11.1l.69.3-.69.33q-.1.05-.1.14z"/>',
  },
  {
    min: 2000,
    body: '<path fill="#00ccb3" d="M1.01 4.38H19v4.5H1.01zm0 6.75H19V19H1.01z"/><path fill="#00a18d" d="M17.88 8.88H2.14v2.25h15.74z"/><path fill="#f2708a" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.13 1h4.5z"/><path fill="#fff" d="m8.88 4.38 1.13-1.7L8.88 1h-4.5l2.25 3.38zM2.7 6.06l-.5-1.03c0-.1-.17-.16-.17-.16L1 4.37l1.03-.49.17-.17.5-1.03.5 1.03q0 .08.16.17l1.04.44-1.04.5q-.17.05-.17.2zM17.88 10l-.33-.69c0-.07-.11-.1-.11-.1l-.69-.33.69-.33.11-.11.33-.69.32.69s.05.08.11.1l.69.3-.69.33q-.1.05-.1.14z"/>',
  },
  {
    min: 3000,
    body: '<path fill="#deb2ff" d="M1.01 4.38H19v4.5H1.01zm0 6.75H19V19H1.01z"/><path fill="#bc66ff" d="M17.88 8.88H2.14v2.24h15.74z"/><path fill="#1475e1" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.13 1h4.5z"/><path fill="#fff" d="m8.88 4.38 1.13-1.7L8.88 1h-4.5l2.25 3.38zM2.7 6.06l-.5-1.03c0-.1-.17-.16-.17-.16L1 4.37l1.03-.49.17-.17.5-1.03.5 1.03q0 .08.16.17l1.04.44-1.04.5q-.17.05-.17.2zM17.88 10l-.33-.69c0-.08-.11-.1-.11-.1l-.69-.34.69-.32.11-.11.33-.69.32.69s.05.08.11.1l.69.3-.69.33q-.1.05-.1.14z"/>',
  },
  {
    min: 4000,
    body: '<path fill="#f2708a" d="M1.01 4.38H19v4.5H1.01zm0 6.75H19V19H1.01z"/><path fill="#e9113c" d="M17.88 8.88H2.14v2.24h15.74z"/><path fill="#53fc18" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.13 1h4.5z"/><path fill="#fff" d="m8.88 4.38 1.13-1.7L8.88 1h-4.5l2.25 3.38zM2.7 6.06l-.5-1.03c0-.1-.17-.16-.17-.16L1 4.37l1.03-.49.17-.17.5-1.03.5 1.03q0 .08.16.17l1.04.44-1.04.5q-.17.05-.17.2zM17.88 10l-.33-.69c0-.08-.11-.1-.11-.1l-.69-.34.69-.32.11-.11.33-.69.32.69s.05.08.11.1l.69.3-.69.33q-.1.05-.1.14z"/>',
  },
  {
    min: 5000,
    body: '<path fill="#ffc466" d="M1.01 4.38H19v4.5H1.01zm0 6.75H19V19H1.01z"/><path fill="#ff9d00" d="M17.88 8.88H2.14v2.24h15.74z"/><path fill="#53fc18" d="M13.38 4.38h-1.13V19h-4.5V4.38h1.13L11.13 1h4.5z"/><path fill="#fff" d="m8.88 4.38 1.13-1.7L8.88 1h-4.5l2.25 3.38zM2.7 6.06l-.5-1.03c0-.1-.17-.16-.17-.16L1 4.37l1.03-.49.17-.17.5-1.03.5 1.03q0 .08.16.17l1.04.44-1.04.5q-.17.05-.17.2zM17.88 10l-.33-.69c0-.08-.11-.1-.11-.1l-.69-.34.69-.32.11-.11.33-.69.32.69s.05.08.11.1l.69.3-.69.33q-.1.05-.1.14z"/>',
  },
];

const cache = new Map<number, string>();

/** The badge picture for a chatter who has gifted `count` subs, as an image address; null for none gifted. */
export function giftBadgeUrl(count: number): string | null {
  if (!(count >= 1)) return null;
  const tier = [...TIERS].reverse().find((t) => count >= t.min);
  if (!tier) return null;
  let url = cache.get(tier.min);
  if (!url) {
    url = `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">${tier.body}</svg>`)}`;
    cache.set(tier.min, url);
  }
  return url;
}
