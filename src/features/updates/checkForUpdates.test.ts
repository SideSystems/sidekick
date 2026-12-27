import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", () => ({ call }));

import { checkForUpdates, useUpdates } from "./updates";

describe("checkForUpdates", () => {
  beforeEach(() => useUpdates.setState({ phase: "idle", info: null, error: null, upToDate: false, disabled: false }));

  it("says up to date only after a real check", async () => {
    call.mockResolvedValue({ info: null, disabled: false });
    await checkForUpdates();
    expect(useUpdates.getState()).toMatchObject({ phase: "idle", upToDate: true, disabled: false });
  });

  it("does not call a development build up to date", async () => {
    call.mockResolvedValue({ info: null, disabled: true });
    await checkForUpdates();
    expect(useUpdates.getState()).toMatchObject({ phase: "idle", upToDate: false, disabled: true });
  });
});
