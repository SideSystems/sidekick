/**
 * Image links that chat shows inline. Only well-known image hosts: loading an
 * arbitrary URL would leak every viewer's IP to whoever posted it. The same
 * hosts are allowed in the CSP (tauri.conf.json → img-src).
 */
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|avif)$/i;

/** Hosts whose direct image URLs (ending in an image extension) are shown. */
const DIRECT_HOSTS = new Set([
  "i.imgur.com",
  "ctrlv.cz",
  "ctrlv.link",
  "kappalol.com",
  "i.redd.it",
  "media.tenor.com",
  "media.giphy.com",
  "i.giphy.com",
  "pbs.twimg.com",
  "cdn.discordapp.com",
  "media.discordapp.net",
  "files.kick.com",
]);

/** Giphy and Tenor serve media from numbered hosts too (media0.giphy.com, media1.tenor.com). */
const GIF_CDN = /^(?:media\d*|i|c)\.(?:giphy|tenor)\.com$/;

/** Giphy page and embed links (giphy.com/gifs/funny-cat-3o7TKSjRrfIPjeiVyM): the id is the last dash-separated part. */
const GIPHY_PAGE = /^\/(?:gifs|stickers|embed|clips)\/(?:[A-Za-z0-9_]+-)*([A-Za-z0-9]{8,24})\/?$/;

/** Tenor page links (tenor.com/view/hello-gif-27184381, optionally with a language prefix): the slug that ends in the numeric id. */
const TENOR_VIEW = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?view\/([A-Za-z0-9_-]{1,200}-\d{5,25})\/?$/;

/** imgur ids:page links (imgur.com/AbC123) map to the direct image; albums and galleries don't. */
const IMGUR_ID = /^\/([A-Za-z0-9]{5,8})(?:\.[a-z]+)?$/;

/** The direct image URL to show for a link, or `null` when it isn't an image we embed. */
export function imageUrlFor(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if ((host === "imgur.com" || host === "www.imgur.com" || host === "m.imgur.com") && IMGUR_ID.test(url.pathname)) {
    const id = IMGUR_ID.exec(url.pathname)?.[1];
    return `https://i.imgur.com/${id}.jpg`;
  }
  if ((host === "giphy.com" || host === "www.giphy.com") && GIPHY_PAGE.test(url.pathname)) {
    const id = GIPHY_PAGE.exec(url.pathname)?.[1];
    return `https://media.giphy.com/media/${id}/giphy.gif`;
  }
  if ((DIRECT_HOSTS.has(host) || GIF_CDN.test(host)) && IMAGE_EXT.test(url.pathname)) return url.href;
  // Twitter serves images as /media/<id>?format=jpg.
  if (host === "pbs.twimg.com" && url.pathname.startsWith("/media/") && url.searchParams.has("format")) return url.href;
  return null;
}

// ctrlv.sk is the same service under a Slovak name: the same codes, and the picture is also on ctrlv.cz, which the app already loads from.
const CTRLV_HOSTS = new Set(["ctrlv.cz", "www.ctrlv.cz", "ctrlv.link", "www.ctrlv.link", "ctrlv.sk", "www.ctrlv.sk"]);

// Newer media links carry a long "v1.<base64>" segment before the id.
const GIPHY_MEDIA = /^\/media\/(?:v1\.[A-Za-z0-9_-]+\/)?([A-Za-z0-9]{8,24})\/[^/]+$/;

/** Tenor names a GIF's size by the letter after "AAAA": C is the full size (several MB), M the small one. */
const TENOR_MEDIA = /^((?:\/m)?\/[A-Za-z0-9_-]{11}AAAA)[A-Za-z0-9](\/[^/]+\.gif)$/;

/** A small version of a Giphy or Tenor GIF for a grid of many; any other image as it is. */
export function gridPreview(image: string): string {
  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return image;
  }
  if (url.protocol !== "https:" || !GIF_CDN.test(url.hostname)) return image;
  if (url.hostname.endsWith("giphy.com")) {
    const id = GIPHY_MEDIA.exec(url.pathname)?.[1];
    return id ? `https://media.giphy.com/media/${id}/200w.webp` : image;
  }
  return TENOR_MEDIA.test(url.pathname) ? url.origin + url.pathname.replace(TENOR_MEDIA, "$1M$2") : image;
}

/** A shorter link that shows the same GIF (Giphy: giphy.com/gifs/ID, Tenor: tenor.com/view/gif-ID), or the link itself when there is none. */
export function shortLink(link: string): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link;
  }
  if (url.protocol !== "https:" || url.username || url.password) return link;
  const host = url.hostname.toLowerCase();
  let short = link;
  if (host === "giphy.com" || host === "www.giphy.com") {
    const id = GIPHY_PAGE.exec(url.pathname)?.[1];
    if (id) short = `https://giphy.com/gifs/${id}`;
  } else if (GIF_CDN.test(host) && host.endsWith("giphy.com")) {
    const id = GIPHY_MEDIA.exec(url.pathname)?.[1];
    if (id) short = `https://giphy.com/gifs/${id}`;
  } else if (host === "tenor.com" || host === "www.tenor.com") {
    const id = TENOR_VIEW.exec(url.pathname)?.[1]?.match(/\d+$/)?.[0];
    if (id) short = `https://tenor.com/view/gif-${id}`;
  }
  return short.length < link.length ? short : link;
}

/** The slug of a Tenor page link (…/view/hello-gif-27184381 → "hello-gif-27184381"); its GIF is resolved natively. */
export function tenorSlug(link: string): string | null {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || (url.hostname !== "tenor.com" && url.hostname !== "www.tenor.com")) return null;
    return TENOR_VIEW.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The share code of a ctrlv page link (https://ctrlv.cz/PL22 → "PL22"); its image is resolved natively. */
export function ctrlvCode(link: string): string | null {
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || !CTRLV_HOSTS.has(url.hostname.toLowerCase())) return null;
    const match = /^\/([A-Za-z0-9]{2,16})\/?$/.exec(url.pathname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Whether a link is a ctrlv picture: a share page or the picture itself (https://ctrlv.cz/shots/…). */
export function isCtrlvPicture(link: string): boolean {
  if (ctrlvCode(link)) return true;
  try {
    const url = new URL(link);
    return url.protocol === "https:" && CTRLV_HOSTS.has(url.hostname.toLowerCase()) && url.pathname.startsWith("/shots/");
  } catch {
    return false;
  }
}

const KAPPALOL_RESERVED = new Set(["uploaders", "api", "delete", "login", "register", "terms", "privacy", "about", "faq"]);

/** The share id of a kappalol.com link (https://kappalol.com/abc123 → "abc123"); resolved natively to image or video. */
export function kappalolId(link: string): string | null {
  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== "kappalol.com" && host !== "www.kappalol.com")) return null;
    const match = /^\/([A-Za-z0-9_-]{2,32})\/?$/.exec(url.pathname);
    const id = match?.[1];
    if (!id || KAPPALOL_RESERVED.has(id.toLowerCase())) return null;
    return id;
  } catch {
    return null;
  }
}
