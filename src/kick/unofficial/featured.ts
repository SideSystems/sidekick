/**
 * UNDOCUMENTED: web.kick.com/api/v1/livestreams/featured — the list the kick.com
 * home page shows. The official API has no "featured"/"popular" ordering
 * (v2 livestreams are sorted oldest first). `language` is required and single.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import type { StreamCard } from "@/kick/types";
import { t } from "@/i18n";

export const LivestreamSchema = z.object({
  title: z.string().nullish(),
  viewer_count: z.number().nullish(),
  start_time: z.string().nullish(),
  is_mature: z.boolean().nullish(),
  thumbnail: z.object({ src: z.string().nullish() }).nullish(),
  category: z.object({ id: z.number(), name: z.string(), slug: z.string().nullish() }).nullish(),
  channel: z.object({ slug: z.string(), username: z.string().nullish(), profile_pic: z.string().nullish() }),
});

const ResponseSchema = z.object({ data: z.object({ livestreams: z.array(LivestreamSchema) }) });

export function kickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

export function toCard(raw: z.infer<typeof LivestreamSchema>): StreamCard {
  return {
    slug: raw.channel.slug,
    username: raw.channel.username ?? raw.channel.slug,
    avatarUrl: kickImage(raw.channel.profile_pic),
    title: raw.title ?? "",
    viewers: raw.viewer_count ?? 0,
    startedAt: raw.start_time ?? "",
    thumbnailUrl: kickImage(raw.thumbnail?.src),
    category: raw.category ? { id: raw.category.id, name: raw.category.name, slug: raw.category.slug ?? undefined } : null,
    mature: raw.is_mature ?? false,
  };
}

export async function getFeaturedLivestreams(language: string): Promise<StreamCard[]> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: "/api/v1/livestreams/featured",
      query: [["language", language]],
      body: null,
      auth: "auto",
    },
  });
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Featured streams returned an unexpected shape"));
  return parsed.data.data.livestreams.map(toCard);
}

/** Languages offered on the home page, in display order. */
export const FEATURED_LANGUAGES = [
  { code: "cs", label: "Čeština" },
  { code: "sk", label: "Slovenčina" },
  { code: "en", label: "English" },
  { code: "de", label: "Deutsch" },
  { code: "pl", label: "Polski" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "fr", label: "Français" },
] as const;

export function defaultFeaturedLanguage(): string {
  const preferred = navigator.language.slice(0, 2).toLowerCase();
  return FEATURED_LANGUAGES.some((l) => l.code === preferred) ? preferred : "en";
}
