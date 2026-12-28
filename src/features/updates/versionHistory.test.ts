import { beforeEach, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/ipc", () => ({ call }));
vi.mock("@/lib/persist", async (original) => ({
  ...(await original<object>()),
  readPersisted: async (key: string) => saved.get(key),
  writePersisted: async (key: string, value: unknown) => void saved.set(key, value),
}));

import { checkForUpdates, loadVersionHistory, useUpdates, useVersionHistory } from "./updates";

const items = [{ version: "0.9.2", date: "2026-12-20", notes: "Notes" }];
/** GitHub allows 60 questions an hour from one address and refuses the rest with this. */
const refused = { kind: "http", status: 403, message: "HTTP 403" };
const startApp = () => useVersionHistory.setState({ items: null, loading: false, error: null });

beforeEach(() => {
  saved.clear();
  startApp();
});

it("shows the versions it loaded last time when GitHub refuses", async () => {
  call.mockResolvedValueOnce(items);
  await loadVersionHistory();
  startApp();
  call.mockRejectedValueOnce(refused);
  await loadVersionHistory();
  expect(useVersionHistory.getState()).toEqual({ items, loading: false, error: null });
});

it("blames GitHub and not Kick when there is nothing to show", async () => {
  call.mockRejectedValueOnce(refused);
  await loadVersionHistory();
  expect(useVersionHistory.getState().error).toMatch(/GitHub/);
  call.mockRejectedValueOnce(refused);
  await checkForUpdates();
  expect(useUpdates.getState().error).toMatch(/GitHub/);
});
