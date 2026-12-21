/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug}/links — the channel's panels
 * (the image blocks with text under the stream: "About me", donations,
 * sponsors). Public, read-only. Replace when Kick ships an official endpoint.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface ChannelPanel {
  id: number;
  title: string | null;
  /** Plain text with line breaks; may contain URLs, e-mails and [text](url) links. */
  description: string | null;
  /** Where the panel's image leads; https only. */
  link: string | null;
  imageUrl: string | null;
}

const PanelSchema = z.object({
  id: z.number(),
  title: z.string().nullish(),
  description: z.string().nullish(),
  link: z.string().nullish(),
  order: z.number().nullish(),
  image: z.object({ url: z.string().nullish() }).nullish(),
});

export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function safeKickImage(value: string | null | undefined): string | null {
  const url = safeHttpsUrl(value);
  if (!url) return null;
  const host = new URL(url).hostname;
  return host === "kick.com" || host.endsWith(".kick.com") ? url : null;
}

/** Malformed panels are skipped, not fatal; empty ones (no image, no text) too. */
export function parsePanels(raw: unknown): ChannelPanel[] {
  if (!Array.isArray(raw)) throw new KickError("invalid_response", t("Channel panels returned an unexpected shape"));
  return raw
    .map((item) => PanelSchema.safeParse(item))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((p) => ({
      id: p.id,
      title: p.title?.trim() || null,
      description: p.description?.trim() || null,
      link: safeHttpsUrl(p.link),
      imageUrl: safeKickImage(p.image?.url),
    }))
    .filter((p) => p.imageUrl !== null || p.title !== null || p.description !== null);
}

export async function getChannelPanels(slug: string): Promise<ChannelPanel[]> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/links`, query: [], body: null, auth: "auto" },
  });
  return parsePanels(raw);
}
