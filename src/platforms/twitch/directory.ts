import { z } from "zod";
import type { LiveStream } from "@/kick/types";
import type { Category, CategoryDetail } from "@/kick/unofficial/categories";
import { twitchGql, twitchGqlBatch } from "./gql";
import { helix } from "./session";

/** A Twitch category's address in the app: `/category/twitch:<slug>` (Kick's own categories stay bare slugs). */
export const TWITCH_CATEGORY_PREFIX = "twitch:";
export const twitchCategorySlug = (slug: string) => `${TWITCH_CATEGORY_PREFIX}${slug}`;
export const isTwitchCategory = (slug: string) => slug.startsWith(TWITCH_CATEGORY_PREFIX);

// Anonymous GQL gives one page only: it refuses a cursor ("failed integrity check"). Signed in to Twitch, Helix pages (below).
/** The most `games` takes at once. */
const GAMES = 100;
/** The most `streams` takes at once. */
const STREAMS = 30;

const GameSchema = z.object({
  id: z.string(),
  name: z.string(),
  displayName: z.string().nullish(),
  slug: z.string(),
  viewersCount: z.number().nullish(),
  boxArtURL: z.string().nullish(),
  tags: z.array(z.object({ localizedName: z.string() })).nullish(),
});
type Game = z.infer<typeof GameSchema>;

const GAME_FIELDS = `id name displayName slug viewersCount boxArtURL(width: 285, height: 380) tags(tagType: CONTENT) { localizedName }`;

function toCategory(g: Game): Category {
  return {
    id: Number(g.id),
    slug: twitchCategorySlug(g.slug),
    name: g.displayName || g.name,
    viewers: g.viewersCount ?? 0,
    bannerUrl: g.boxArtURL ?? null,
    tags: (g.tags ?? []).map((t) => t.localizedName),
    parent: null,
    mature: false,
  };
}

const GamesSchema = z.object({
  data: z.object({
    games: z.object({
      edges: z.array(z.object({ node: GameSchema })),
    }),
  }),
});

export function parseTwitchGames(raw: unknown): Category[] {
  const parsed = GamesSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch categories: unexpected answer");
  return parsed.data.data.games.edges.map((e) => toCategory(e.node));
}

/** Twitch's most watched categories. */
export async function getTwitchGames(): Promise<Category[]> {
  return parseTwitchGames(await twitchGql(`{ games(first: ${GAMES}) { edges { node { ${GAME_FIELDS} } } } }`));
}

const StreamNodeSchema = z.object({
  title: z.string().nullish(),
  viewersCount: z.number().nullish(),
  createdAt: z.string(),
  previewImageURL: z.string().nullish(),
  game: z.object({ id: z.string(), name: z.string(), slug: z.string().nullish() }).nullish(),
  broadcaster: z.object({ id: z.string(), login: z.string(), displayName: z.string(), profileImageURL: z.string().nullish() }).nullable(),
});
type StreamNode = z.infer<typeof StreamNodeSchema>;
const StreamEdgesSchema = z.object({ edges: z.array(z.object({ node: StreamNodeSchema })) });

function toStream(s: StreamNode, game: { id: string; name: string; slug: string | null } | null): LiveStream | null {
  if (!s.broadcaster) return null;
  const g = s.game ?? game;
  return {
    platform: "twitch",
    slug: s.broadcaster.login,
    userId: Number(s.broadcaster.id),
    username: s.broadcaster.displayName,
    avatarUrl: s.broadcaster.profileImageURL ?? null,
    title: s.title ?? "",
    viewers: s.viewersCount ?? 0,
    startedAt: s.createdAt,
    thumbnailUrl: s.previewImageURL ?? null,
    category: g ? { id: Number(g.id), name: g.name, slug: g.slug ? twitchCategorySlug(g.slug) : undefined } : null,
    mature: false,
  };
}

function streamsOf(edges: z.infer<typeof StreamEdgesSchema>, game: { id: string; name: string; slug: string | null } | null): LiveStream[] {
  return edges.edges.flatMap((e) => toStream(e.node, game) ?? []);
}

const STREAM_FIELDS = `title viewersCount createdAt previewImageURL(width: 440, height: 248) broadcaster { id login displayName profileImageURL(width: 70) }`;

export function parseTwitchStreams(raw: unknown): LiveStream[] {
  const parsed = z.object({ data: z.object({ streams: StreamEdgesSchema }) }).safeParse(raw);
  if (!parsed.success) throw new Error("Twitch streams: unexpected answer");
  return streamsOf(parsed.data.data.streams, null);
}

export function parseTwitchGameStreams(raw: unknown): LiveStream[] {
  const parsed = z
    .object({
      data: z.object({ game: z.object({ id: z.string(), name: z.string(), slug: z.string(), streams: StreamEdgesSchema }).nullable() }),
    })
    .safeParse(raw);
  if (!parsed.success) throw new Error("Twitch streams: unexpected answer");
  const game = parsed.data.data.game;
  return game ? streamsOf(game.streams, game) : [];
}

/** Twitch's live streams by viewers, in one category (its Twitch slug) or all; `language` is Kick's code ("cs"). */
export async function getTwitchStreams(options: { game?: string; language: string | null }): Promise<LiveStream[]> {
  if (options.game) {
    // A category's streams take the code as Kick writes it ("cs"); all streams take Twitch's Language enum ("CS").
    const languages = options.language ? [options.language] : null;
    const query = `query($slug: String!, $languages: [String!]) { game(slug: $slug) { id name slug streams(first: ${STREAMS}, options: { languages: $languages }) { edges { node { ${STREAM_FIELDS} } } } } }`;
    return parseTwitchGameStreams(await twitchGql(query, { slug: options.game, languages }));
  }
  const languages = options.language ? [options.language.toUpperCase()] : null;
  const query = `query($languages: [Language!]) { streams(first: ${STREAMS}, options: { languages: $languages }) { edges { node { ${STREAM_FIELDS} game { id name slug } } } } }`;
  return parseTwitchStreams(await twitchGql(query, { languages }));
}

const GameDetailSchema = z.object({
  data: z.object({ game: GameSchema.extend({ followersCount: z.number().nullish(), description: z.string().nullish() }).nullable() }),
});

export function parseTwitchGame(raw: unknown): CategoryDetail | null {
  const parsed = GameDetailSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch category: unexpected answer");
  const g = parsed.data.data.game;
  return g ? { ...toCategory(g), description: g.description ?? null, followers: g.followersCount ?? null, followed: false } : null;
}

/** One Twitch category by its Twitch slug ("just-chatting"), or by its name; null if Twitch has none. */
export async function getTwitchGame(by: { slug: string } | { name: string }): Promise<CategoryDetail | null> {
  const [arg, value] = "slug" in by ? ["slug", by.slug] : ["name", by.name];
  const query = `query($v: String!) { game(${arg}: $v) { ${GAME_FIELDS} followersCount description } }`;
  return parseTwitchGame(await twitchGql(query, { v: value }));
}

export interface TwitchSearchChannel {
  login: string;
  name: string;
  avatarUrl: string | null;
  viewers: number | null;
  /** The stream's, while it is live. */
  title: string | null;
  thumbnailUrl: string | null;
}

export interface TwitchSearchResults {
  channels: TwitchSearchChannel[];
  categories: Array<{ slug: string; name: string; thumbnailUrl: string | null }>;
}

const SearchSchema = z.object({
  data: z.object({
    searchUsers: z.object({
      edges: z.array(
        z.object({
          node: z.object({
            login: z.string(),
            displayName: z.string(),
            profileImageURL: z.string().nullish(),
            stream: z
              .object({ viewersCount: z.number().nullish(), title: z.string().nullish(), previewImageURL: z.string().nullish() })
              .nullish(),
          }),
        }),
      ),
    }),
    searchCategories: z.object({
      edges: z.array(z.object({ node: z.object({ slug: z.string(), name: z.string(), boxArtURL: z.string().nullish() }) })),
    }),
  }),
});

export function parseTwitchSearch(raw: unknown): TwitchSearchResults {
  const parsed = SearchSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch search: unexpected answer");
  const { searchUsers, searchCategories } = parsed.data.data;
  return {
    channels: searchUsers.edges.map(({ node: u }) => ({
      login: u.login,
      name: u.displayName,
      avatarUrl: u.profileImageURL ?? null,
      viewers: u.stream ? (u.stream.viewersCount ?? 0) : null,
      title: u.stream?.title ?? null,
      thumbnailUrl: u.stream?.previewImageURL ?? null,
    })),
    categories: searchCategories.edges.map(({ node: c }) => ({
      slug: twitchCategorySlug(c.slug),
      name: c.name,
      thumbnailUrl: c.boxArtURL ?? null,
    })),
  };
}

/** Twitch channels and categories matching what was typed. */
export async function searchTwitch(term: string): Promise<TwitchSearchResults> {
  const query = `query($q: String!) {
    searchUsers(userQuery: $q, first: 5) { edges { node { login displayName profileImageURL(width: 70) stream { viewersCount title previewImageURL(width: 144, height: 80) } } } }
    searchCategories(query: $q, first: 4) { edges { node { slug name boxArtURL(width: 57, height: 76) } } }
  }`;
  return parseTwitchSearch(await twitchGql(query, { q: term.slice(0, 100) }));
}

// --- Paged lists through Helix (signed in to Twitch) -------------------------------------------------------------------------------

export interface TwitchPage<T> {
  items: T[];
  /** Cursor of the next page, null at the end. */
  next: string | null;
}

/** Helix's page size limit. */
const HELIX_PAGE = 100;

const HelixPaginationSchema = z.object({ cursor: z.string().optional() }).optional();

const HelixGamesSchema = z.object({ data: z.array(z.object({ id: z.string() })), pagination: HelixPaginationSchema });

/** GQL refuses more aliased root fields than this in one query. */
const MAX_ALIASES = 15;

/**
 * Helix lists games without viewers, slug or tags: GQL fills them in, one aliased `game(id:)` per game, 15 to a query, the queries
 * batched into one request.
 */
async function gamesByIds(ids: string[]): Promise<Category[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += MAX_ALIASES) chunks.push(ids.slice(i, i + MAX_ALIASES));
  if (chunks.length === 0) return [];
  const answers = await twitchGqlBatch(
    chunks.map((chunk) => `{ ${chunk.map((id, i) => `g${i}: game(id: ${JSON.stringify(id)}) { ${GAME_FIELDS} }`).join(" ")} }`),
  );
  return chunks.flatMap((chunk, c) => {
    const data = (answers[c] as { data?: Record<string, unknown> } | undefined)?.data;
    return chunk.flatMap((_, i) => {
      const game = GameSchema.safeParse(data?.[`g${i}`]);
      return game.success ? [toCategory(game.data)] : [];
    });
  });
}

/** Twitch's categories by viewers, a page at a time (Helix `/games/top`). */
export async function getTwitchGamesPage(after: string | null): Promise<TwitchPage<Category>> {
  const query: Array<[string, string]> = [["first", String(HELIX_PAGE)]];
  if (after) query.push(["after", after]);
  const parsed = HelixGamesSchema.safeParse(await helix("/games/top", query));
  if (!parsed.success) throw new Error("Twitch categories: unexpected answer");
  const { data, pagination } = parsed.data;
  return { items: await gamesByIds(data.map((g) => g.id)), next: data.length > 0 ? (pagination?.cursor ?? null) : null };
}

const HelixStreamSchema = z.object({
  user_id: z.string(),
  user_login: z.string(),
  user_name: z.string(),
  game_id: z.string(),
  game_name: z.string(),
  title: z.string(),
  viewer_count: z.number(),
  started_at: z.string(),
  thumbnail_url: z.string(),
  is_mature: z.boolean().optional(),
});
const HelixStreamsSchema = z.object({ data: z.array(HelixStreamSchema), pagination: HelixPaginationSchema });

export function parseHelixStreams(raw: unknown, avatars: ReadonlyMap<string, string>): TwitchPage<LiveStream> {
  const parsed = HelixStreamsSchema.safeParse(raw);
  if (!parsed.success) throw new Error("Twitch streams: unexpected answer");
  const { data, pagination } = parsed.data;
  return {
    items: data.map((s) => ({
      platform: "twitch",
      slug: s.user_login,
      userId: Number(s.user_id),
      username: s.user_name,
      avatarUrl: avatars.get(s.user_id) ?? null,
      title: s.title,
      viewers: s.viewer_count,
      startedAt: s.started_at,
      thumbnailUrl: s.thumbnail_url.replace("{width}", "440").replace("{height}", "248"),
      // Helix gives the category's name, not its slug: shown, not linked.
      category: s.game_id ? { id: Number(s.game_id), name: s.game_name } : null,
      mature: s.is_mature ?? false,
    })),
    next: data.length > 0 ? (pagination?.cursor ?? null) : null,
  };
}

const AvatarsSchema = z.object({
  data: z.object({ users: z.array(z.object({ id: z.string(), profileImageURL: z.string().nullish() }).nullable()) }),
});

/** Profile pictures by user id (Helix streams have none). */
async function avatarsOf(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const parsed = AvatarsSchema.safeParse(
    await twitchGql(`query($ids: [ID!]) { users(ids: $ids) { id profileImageURL(width: 70) } }`, { ids }),
  );
  const users = parsed.success ? parsed.data.data.users : [];
  return new Map(users.flatMap((u) => (u?.profileImageURL ? [[u.id, u.profileImageURL] as const] : [])));
}

/** Twitch's live streams by viewers, a page at a time (Helix `/streams`), in one category (its Twitch id) or all. */
export async function getTwitchStreamsPage(options: {
  gameId?: number;
  language: string | null;
  after: string | null;
}): Promise<TwitchPage<LiveStream>> {
  const query: Array<[string, string]> = [["first", String(HELIX_PAGE)]];
  if (options.gameId !== undefined) query.push(["game_id", String(options.gameId)]);
  if (options.language) query.push(["language", options.language]);
  if (options.after) query.push(["after", options.after]);
  const raw = await helix("/streams", query);
  const ids = HelixStreamsSchema.safeParse(raw).data?.data.map((s) => s.user_id) ?? [];
  return parseHelixStreams(raw, await avatarsOf(ids));
}
