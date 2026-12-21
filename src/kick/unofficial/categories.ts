/**
 * UNDOCUMENTED: kick.com/api/v1/subcategories (the Browse → Categories grid),
 * kick.com/api/v1/subcategories/{slug} (a category page's header) and
 * web.kick.com/api/v1/livestreams (live streams by viewers, optionally in one
 * category and language, cursor-paged).
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError, toKickError } from "@/kick/errors";
import type { StreamCard } from "@/kick/types";
import { kickImage, LivestreamSchema, toCard } from "./featured";
import { t } from "@/i18n";

export interface Category {
  id: number;
  slug: string;
  name: string;
  viewers: number;
  /** Portrait (3:4) cover art. */
  bannerUrl: string | null;
  tags: string[];
  /** The top-level group, e.g. "IRL" or "Games". */
  parent: { name: string; icon: string | null } | null;
  mature: boolean;
}

export interface CategoryDetail extends Category {
  description: string | null;
  followers: number | null;
  /** Whether the signed-in viewer follows it (false when signed out). */
  followed: boolean;
}

const CategorySchema = z.object({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  viewers: z.number().nullish(),
  tags: z.array(z.string()).nullish(),
  is_mature: z.boolean().nullish(),
  description: z.string().nullish(),
  followers_count: z.number().nullish(),
  followed: z.boolean().nullish(),
  banner: z.object({ url: z.string().nullish(), src: z.string().nullish() }).nullish(),
  category: z.object({ name: z.string(), icon: z.string().nullish() }).nullish(),
});

const PageSchema = z.object({
  current_page: z.number(),
  last_page: z.number(),
  data: z.array(CategorySchema),
});

function toCategory(raw: z.infer<typeof CategorySchema>): Category {
  return {
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    viewers: raw.viewers ?? 0,
    bannerUrl: kickImage(raw.banner?.url ?? raw.banner?.src),
    tags: raw.tags ?? [],
    parent: raw.category ? { name: raw.category.name, icon: raw.category.icon ?? null } : null,
    mature: raw.is_mature ?? false,
  };
}

/**
 * A category slug as one URL path segment. Some Kick slugs are plain names ("Leaf it Alone"),
 * so everything but `[A-Za-z0-9_-]` is sent as `%XX` of its UTF-8 bytes — the native layer
 * accepts no other characters in a path.
 */
export function encodeSlugSegment(slug: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(slug)) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9_-]/.test(c) ? c : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

export const CATEGORIES_PER_PAGE = 32;

/** Categories ordered by live viewers. Pages start at 1. */
export async function getCategories(page: number): Promise<{ categories: Category[]; hasMore: boolean }> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "web",
      method: "GET",
      path: "/api/v1/subcategories",
      query: [
        ["limit", String(CATEGORIES_PER_PAGE)],
        ["page", String(page)],
      ],
      body: null,
      auth: "auto",
    },
  });
  const parsed = PageSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Categories returned an unexpected shape"));
  return { categories: parsed.data.data.map(toCategory), hasMore: parsed.data.current_page < parsed.data.last_page };
}

/** `null` when there's no such category. */
export async function getCategory(slug: string): Promise<CategoryDetail | null> {
  let raw: unknown;
  try {
    raw = await call<unknown>("kick_request", {
      request: { api: "web", method: "GET", path: `/api/v1/subcategories/${encodeSlugSegment(slug)}`, query: [], body: null, auth: "auto" },
    });
  } catch (error) {
    if (toKickError(error).status === 404) return null;
    throw error;
  }
  const parsed = CategorySchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Category returned an unexpected shape"));
  return {
    ...toCategory(parsed.data),
    description: parsed.data.description || null,
    followers: parsed.data.followers_count ?? null,
    followed: parsed.data.followed ?? false,
  };
}

const LivestreamsSchema = z.object({
  data: z.object({
    livestreams: z.array(LivestreamSchema),
    pagination: z.object({ next_cursor: z.string().nullish() }).nullish(),
  }),
});

export const STREAMS_PER_PAGE = 24;

/** Live streams by viewers, in a category and/or language when given. */
export async function getLivestreams(options: {
  categoryId?: number;
  language?: string | null;
  after?: string | null;
}): Promise<{ streams: StreamCard[]; next: string | null }> {
  const query: Array<[string, string]> = [
    ["limit", String(STREAMS_PER_PAGE)],
    ["sort", "viewer_count_desc"],
  ];
  if (options.categoryId !== undefined) query.push(["category_id", String(options.categoryId)]);
  if (options.language) query.push(["language", options.language]);
  if (options.after) query.push(["after", options.after]);
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: "/api/v1/livestreams", query, body: null, auth: "auto" },
  });
  const parsed = LivestreamsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Live streams returned an unexpected shape"));
  const streams = parsed.data.data.livestreams.map(toCard);
  const next = parsed.data.data.pagination?.next_cursor ?? null;
  return { streams, next: streams.length > 0 ? next : null };
}

/** Follows or unfollows (Kick toggles); needs the website session. */
export async function toggleCategoryFollow(slug: string): Promise<void> {
  await call("kick_request", {
    request: {
      api: "web",
      method: "POST",
      path: `/api/v1/subcategories/${encodeSlugSegment(slug)}/toggle-follow`,
      query: [],
      body: null,
      auth: "user",
    },
  });
}
