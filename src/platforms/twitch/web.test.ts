import { beforeEach, expect, it, vi } from "vitest";

const answers: ((answer: string | { warning: string[] }) => void)[] = [];
vi.mock("@/lib/ipc", () => ({ call: vi.fn(() => new Promise((resolve) => answers.push(resolve))) }));

const { call } = await import("@/lib/ipc");
const { collectDrops, confirmWarning, useDropCollecting } = await import("./web");

beforeEach(() => {
  answers.length = 0;
  useDropCollecting.setState({ login: null, signedOut: false, warning: null });
});

it("collects for the channel, or says what the user has to do on twitch.tv", async () => {
  const collecting = collectDrops("one");
  answers[0]?.("collecting");
  expect(await collecting).toBe(true);
  expect(useDropCollecting.getState()).toEqual({ login: "one", signedOut: false, warning: null });

  const refused = collectDrops("one");
  answers[1]?.("signed_out");
  await refused;
  expect(useDropCollecting.getState()).toEqual({ login: null, signedOut: true, warning: null });
});

it("confirms the content warning only on the channel where the user did", async () => {
  const text = ["Mature game"];
  const warned = collectDrops("two");
  expect(call).toHaveBeenLastCalledWith("collect_twitch_drops", { login: "two", confirmed: false });
  answers[0]?.({ warning: text });
  await warned;
  expect(useDropCollecting.getState()).toEqual({ login: null, signedOut: false, warning: { login: "two", text } });

  const labels = ["Mature-rated game"];
  confirmWarning("two", labels);
  expect(useDropCollecting.getState().warning).toBeNull();
  void collectDrops("two", labels);
  expect(call).toHaveBeenLastCalledWith("collect_twitch_drops", { login: "two", confirmed: true });
  void collectDrops("two", ["Gambling"]);
  expect(call).toHaveBeenLastCalledWith("collect_twitch_drops", { login: "two", confirmed: false });
  void collectDrops("three", labels);
  expect(call).toHaveBeenLastCalledWith("collect_twitch_drops", { login: "three", confirmed: false });
});

it("does not claim to collect when the player did not start", async () => {
  const collecting = collectDrops("one");
  answers[0]?.("failed");
  expect(await collecting).toBe(false);
  expect(useDropCollecting.getState().login).toBeNull();
});

it("ignores a late answer after the watching stopped", async () => {
  const collecting = collectDrops("one");
  const stopped = collectDrops(null);
  answers[1]?.("collecting");
  answers[0]?.("collecting");
  await Promise.all([collecting, stopped]);
  expect(useDropCollecting.getState().login).toBeNull();
});
