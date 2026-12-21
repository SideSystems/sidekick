import { afterEach, expect, it, vi } from "vitest";
import { getLanguage, setLanguage } from "@/i18n";
import { twitchGql } from "./gql";

const before = getLanguage();
afterEach(() => {
  setLanguage(before);
  vi.unstubAllGlobals();
});

it.each(["en", "cs"] as const)("asks Twitch for names in the app's language (%s)", async (language) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", fetch);
  setLanguage(language);
  await twitchGql("{ games { edges { node { id } } } }");
  expect(new Headers(fetch.mock.calls[0]![1].headers).get("Accept-Language")).toBe(language);
});
