/**
 * UNDOCUMENTED: search.kick.com/api/v1/search — the kick.com search box.
 * Channels (prefix matches, live first) and live streams matching the query.
 * Goes through the native layer: the endpoint only allows kick.com origins.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface SearchChannel {
  slug: string;
  username: string;
  avatarUrl: string | null;
  live: boolean;
  verified: boolean;
}

export interface SearchStream {
  slug: string;
  title: string;
  thumbnailUrl: string | null;
  language: string | null;
  mature: boolean;
}

export interface SearchCategory {
  slug: string;
  name: string;
  thumbnailUrl: string | null;
}

export interface SearchResults {
  channels: SearchChannel[];
  streams: SearchStream[];
  categories: SearchCategory[];
}

const ResponseSchema = z.object({
  data: z.object({
    categories: z
      .array(z.object({ slug: z.string(), name: z.string(), thumbnail: z.object({ src: z.string().nullish() }).nullish() }))
      .nullish(),
    channels: z
      .array(
        z.object({
          slug: z.string(),
          username: z.string().nullish(),
          profile_picture: z.string().nullish(),
          is_live: z.boolean().nullish(),
          is_verified: z.boolean().nullish(),
        }),
      )
      .nullish(),
    livestreams: z
      .array(
        z.object({
          slug: z.string(),
          title: z.string().nullish(),
          language: z.string().nullish(),
          is_mature: z.boolean().nullish(),
          thumbnail: z.object({ src: z.string().nullish() }).nullish(),
        }),
      )
      .nullish(),
  }),
});

function kickImage(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "kick.com" || url.hostname.endsWith(".kick.com")) ? url.href : null;
  } catch {
    return null;
  }
}

export async function searchKick(query: string): Promise<SearchResults> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "search", method: "GET", path: "/api/v1/search", query: [["query", query.slice(0, 100)]], body: null, auth: "auto" },
  });
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Search returned an unexpected shape"));
  const { channels, livestreams, categories } = parsed.data.data;
  return {
    categories: (categories ?? []).map((c) => ({ slug: c.slug, name: c.name, thumbnailUrl: kickImage(c.thumbnail?.src) })),
    channels: (channels ?? []).map((c) => ({
      slug: c.slug,
      username: c.username || c.slug,
      avatarUrl: kickImage(c.profile_picture),
      live: c.is_live ?? false,
      verified: c.is_verified ?? false,
    })),
    streams: (livestreams ?? []).map((s) => ({
      slug: s.slug,
      title: s.title ?? "",
      thumbnailUrl: kickImage(s.thumbnail?.src),
      language: s.language ?? null,
      mature: s.is_mature ?? false,
    })),
  };
}
