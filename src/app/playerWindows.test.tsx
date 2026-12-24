import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ClipWindow } from "@/features/channel/ClipWindow";
import { PipWindow } from "@/features/multistream/PipWindow";

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ label: "clip" }) }));
vi.mock("@/features/multistream/MultiPlayer", () => ({ MultiPlayer: () => null }));

it.each([
  ["stream", <PipWindow slug="nightowl" />],
  ["clip", <ClipWindow id="clip_01K9ABCDEF0123456789" />],
])("the ground of a %s window goes see-through while mpv draws under it", (_, page) => {
  const markup = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
  expect(markup).toMatch(/^<div[^>]*bg-black[^>]*>/);
  expect(markup).toMatch(/^<div[^>]*data-hole-path/);
});
