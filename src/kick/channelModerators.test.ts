import { expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));

import { getChannelModerators } from "./unofficial/modTools";

it.each([
  ["a plain list", [{ id: 1, username: "nightowl" }]],
  ["a list in data", { data: [{ user: { username: "nightowl" } }] }],
  ["a named list in data", { data: { moderators: [{ user_username: "nightowl" }] } }],
])("reads the moderators from %s", async (_, answer) => {
  call.mockResolvedValueOnce(answer);
  expect(await getChannelModerators("rivercat")).toEqual(["nightowl"]);
});

it("refuses an answer it does not understand", async () => {
  call.mockResolvedValueOnce({ data: { total: 3 } });
  await expect(getChannelModerators("rivercat")).rejects.toMatchObject({ kind: "invalid_response" });
});
