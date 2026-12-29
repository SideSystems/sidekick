import { ctrlvCode, imageUrlFor, kappalolId, tenorSlug } from "@/lib/imageLinks";

export type SavableKind = "direct" | "discord-image";

const DISCORD_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
const DISCORD_IMAGE = /\.(?:png|jpe?g|webp)$/i;

function parse(link: string): URL | null {
  try {
    return new URL(link);
  } catch {
    return null;
  }
}

/**
 * How a link can be kept: as it is, or (Discord attachment images) by copying the picture to the uploader first, because Discord's signed
 * links expire. Discord GIFs and unknown hosts can't be kept.
 */
export function savableKind(link: string): SavableKind | null {
  const url = parse(link);
  if (!url) return null;
  if (url.protocol === "https:" && DISCORD_HOSTS.has(url.hostname.toLowerCase())) {
    return DISCORD_IMAGE.test(url.pathname) ? "discord-image" : null;
  }
  return imageUrlFor(link) || ctrlvCode(link) || kappalolId(link) || tenorSlug(link) ? "direct" : null;
}

/** The link people posted for an image source of the chat ("ctrlv:CODE", "kappalol:ID", "tenor:SLUG" or a direct URL), which is what gets saved. */
export function linkForSource(source: string): string {
  if (source.startsWith("ctrlv:")) return `https://ctrlv.cz/${source.slice("ctrlv:".length)}`;
  if (source.startsWith("kappalol:")) return `https://kappalol.com/${source.slice("kappalol:".length)}`;
  if (source.startsWith("tenor:")) return `https://tenor.com/view/${source.slice("tenor:".length)}`;
  return source;
}

/** A readable name to start from: the file name, the Tenor/Giphy slug as words, or the ctrlv code. */
export function defaultName(link: string): string {
  const url = parse(link);
  if (!url) return link;
  const slug = tenorSlug(link);
  if (slug) return slug.replace(/-\d+$/, "").replace(/-gif$/, "").replace(/-/g, " ");
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  const stem = last.replace(/\.[A-Za-z0-9]{2,5}$/, "");
  if (url.hostname.endsWith("giphy.com") && /^(?:gifs|stickers|clips|embed)$/.test(url.pathname.split("/")[1] ?? "")) {
    const words = stem.split("-");
    return words.length > 1 ? words.slice(0, -1).join(" ") : stem;
  }
  return stem || url.hostname;
}
