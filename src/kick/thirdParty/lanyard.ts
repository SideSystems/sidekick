/**
 * Lanyard (lanyard.rest) turns a Discord user's presence into a public API: what they play, and what they listen to on Spotify. Only the
 * Spotify part is read here. The answer is validated; the cover must come from Spotify's own image host and the track id must look like one.
 */
import { z } from "zod";
import { t } from "@/i18n";

const API = "https://api.lanyard.rest/v1/users";
const ART_HOST = "https://i.scdn.co/";
const TRACK_ID = /^[A-Za-z0-9]{10,30}$/;

const Response = z.object({
  success: z.literal(true),
  data: z.object({
    listening_to_spotify: z.boolean(),
    spotify: z
      .object({
        song: z.string().min(1),
        artist: z.string(),
        album: z.string().nullish(),
        album_art_url: z.string().nullish(),
        track_id: z.string().nullish(),
        timestamps: z.object({ start: z.number(), end: z.number() }),
      })
      .nullish(),
  }),
});

/** What a person is listening to on Spotify right now. */
export interface NowPlaying {
  track: string;
  /** "A, B" for a song with several artists. */
  artist: string;
  album: string | null;
  artUrl: string | null;
  /** The song's page on Spotify, when the id is usable. */
  url: string | null;
  /** Epoch ms. */
  startsAt: number;
  endsAt: number;
}

/** The song from a Lanyard answer, or null when they are not listening to anything. */
export function parseNowPlaying(raw: unknown): NowPlaying | null {
  const parsed = Response.safeParse(raw);
  if (!parsed.success) return null;
  const { listening_to_spotify, spotify } = parsed.data.data;
  if (!listening_to_spotify || !spotify || spotify.timestamps.end <= spotify.timestamps.start) return null;
  const { track_id, album_art_url, album } = spotify;
  return {
    track: spotify.song,
    artist: spotify.artist
      .split(";")
      .map((a) => a.trim())
      .filter(Boolean)
      .join(", "),
    album: album || null,
    artUrl: album_art_url?.startsWith(ART_HOST) ? album_art_url : null,
    url: track_id && TRACK_ID.test(track_id) ? `https://open.spotify.com/track/${track_id}` : null,
    startsAt: spotify.timestamps.start,
    endsAt: spotify.timestamps.end,
  };
}

/** What a Discord user is listening to, or null. A user Lanyard doesn't know (404) counts as not listening. */
export async function getNowPlaying(discordId: string): Promise<NowPlaying | null> {
  const response = await fetch(`${API}/${discordId}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(t("Lanyard answered {status}", { status: response.status }));
  return parseNowPlaying(await response.json());
}

const Presence = z.object({
  success: z.literal(true),
  data: z.object({
    discord_status: z.string(),
    activities: z.array(z.unknown()),
    listening_to_spotify: z.boolean(),
  }),
});

/** What Lanyard sees of a Discord user, for the SideKick Partner wizard's checklist. */
export interface LanyardPresence {
  /** On Lanyard's server, so Lanyard knows them at all. */
  joined: boolean;
  /** Lanyard sees them online or doing something: the server is allowed to see their activity. */
  visible: boolean;
  /** Spotify shows in their Discord status. */
  spotify: boolean;
}

export function parsePresence(raw: unknown): LanyardPresence {
  const parsed = Presence.safeParse(raw);
  if (!parsed.success) return { joined: false, visible: false, spotify: false };
  const { discord_status, activities, listening_to_spotify } = parsed.data.data;
  return { joined: true, visible: discord_status !== "offline" || activities.length > 0, spotify: listening_to_spotify };
}

/** What Lanyard sees of a Discord user; one it doesn't monitor (404) is not joined. */
export async function getLanyardPresence(discordId: string): Promise<LanyardPresence> {
  const response = await fetch(`${API}/${discordId}`);
  if (response.status === 404) return { joined: false, visible: false, spotify: false };
  if (!response.ok) throw new Error(t("Lanyard answered {status}", { status: response.status }));
  return parsePresence(await response.json());
}
