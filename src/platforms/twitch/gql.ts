import { getLanguage } from "@/i18n";

/** Twitch's web GQL (UNDOCUMENTED). Works anonymously from the webview with the twitch.tv player's public Client ID. */
const GQL_URL = "https://gql.twitch.tv/gql";
const WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const TIMEOUT_MS = 15_000;

async function post(body: unknown): Promise<unknown> {
  const response = await fetch(GQL_URL, {
    method: "POST",
    // Twitch names categories and tags in this language; without it, in the system's rather than the app's.
    headers: { "Client-ID": WEB_CLIENT_ID, "Content-Type": "text/plain;charset=UTF-8", "Accept-Language": getLanguage() },
    body: JSON.stringify(body),
    // A request that hangs ends, so whoever asks again does not pile them up.
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Twitch GQL ${response.status}`);
  return response.json();
}

export function twitchGql(query: string, variables: Record<string, unknown> = {}): Promise<unknown> {
  return post({ query, variables });
}

/** Several queries in one request (GQL takes an array); the answers come back in the same order. */
export async function twitchGqlBatch(queries: readonly string[]): Promise<unknown[]> {
  const answers = await post(queries.map((query) => ({ query })));
  return Array.isArray(answers) ? answers : [];
}
