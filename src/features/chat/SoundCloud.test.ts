import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { messageSongs } from "./SoundCloud";

it("finds at most two songs in a message, each once, and no profiles", () => {
  const song = "https://soundcloud.com/forss/flickermood";
  const text = `https://soundcloud.com/forss ${song} ${song} https://on.soundcloud.com/abcde https://soundcloud.com/forss/sets/soulhack`;
  expect(messageSongs([{ type: "text", text }])).toEqual([song, "https://on.soundcloud.com/abcde"]);
});

it.each(["csp", "devCsp"] as const)("%s lets SoundCloud's player and artwork load", (policy) => {
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as {
    app: { security: Record<"csp" | "devCsp", Record<string, string>> };
  };
  expect(conf.app.security[policy]["frame-src"]?.split(" ")).toContain("https://w.soundcloud.com");
  expect(conf.app.security[policy]["img-src"]?.split(" ")).toContain("https://*.sndcdn.com");
});
