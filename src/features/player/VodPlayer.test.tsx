import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { engineKnownNow } from "./engineChoice";
import { VodPlayer } from "./VodPlayer";

vi.mock("@/lib/platform", async (original) => ({ ...(await original<object>()), platform: "linux" }));
vi.mock("@/app/openInApp", async (original) => ({ ...(await original<object>()), mayHaveNativePlayers: () => true }));
vi.mock("./engineChoice", async (original) => ({ ...(await original<object>()), engineKnownNow: vi.fn() }));

beforeEach(() => void vi.mocked(engineKnownNow).mockReturnValue("mpv"));

it("plays in a <video> unless mpv is allowed: clips and Twitch recordings", () => {
  const props = { src: "https://example.invalid/master.m3u8", title: "A clip" };
  expect(renderToStaticMarkup(<VodPlayer {...props} />)).toContain("<video");
  expect(renderToStaticMarkup(<VodPlayer {...props} native />)).not.toContain("<video");
});
