import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ call }));
vi.mock("@/lib/persist", () => ({ readPersisted: vi.fn(), followPersisted: vi.fn(), writePersisted: vi.fn(() => Promise.resolve()) }));

import SAMPLE from "../../../../server/testing/layout-sample.json";
import { partnerSwitches, setPartners } from "../partners";
import { layoutQuery, setChannelLayout } from "./useChannelLayout";
import { parseLayout } from "./schema";

beforeEach(() => call.mockReset());

describe("partnerSwitches", () => {
  const base = { kickUserId: 1, slug: "rivercat", name: "Rivercat", discordId: null };
  const nobody = { spotifyHidden: false, blerpHidden: false, blerpName: null };

  it("says what the partner chose, whatever the case of the slug", () => {
    setPartners([{ ...base, spotifyHidden: true, blerpHidden: true, blerpName: "river" }]);
    expect(partnerSwitches("RiverCat")).toEqual({ spotifyHidden: true, blerpHidden: true, blerpName: "river" });
  });

  it("hides nothing for a partner saved without the fields, and for a stranger", () => {
    setPartners([base]);
    expect(partnerSwitches("rivercat")).toEqual(nobody);
    expect(partnerSwitches("x")).toEqual(nobody);
  });
});

describe("layoutQuery", () => {
  it("asks every five minutes, once, and never for somebody who is no partner", () => {
    expect(layoutQuery(1)).toMatchObject({ enabled: true, refetchInterval: 300_000, staleTime: 300_000, retry: false });
    expect(layoutQuery(null).enabled).toBe(false);
  });

  it("reads what the server sends: blocks, or nothing saved", async () => {
    const client = new QueryClient();
    call.mockResolvedValueOnce({ ...SAMPLE, v: undefined, at: "2027-01-02T10:00:00Z" });
    expect(await client.fetchQuery(layoutQuery(1))).toEqual(parseLayout(SAMPLE));
    expect(call).toHaveBeenCalledWith("partners_layout", { kickUserId: 1 });
    call.mockResolvedValueOnce(null);
    expect(await client.fetchQuery(layoutQuery(2))).toBeNull();
  });

  it("shows the publisher what they published without asking", async () => {
    const client = new QueryClient();
    const layout = parseLayout(SAMPLE)!;
    await setChannelLayout(client, 3, layout);
    expect(await client.fetchQuery(layoutQuery(3))).toEqual(layout);
    expect(call).not.toHaveBeenCalled();
  });

  it("an older question answered later does not hide what was published", async () => {
    const client = new QueryClient();
    const layout = parseLayout(SAMPLE)!;
    let answer!: (value: null) => void;
    call.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const older = client.fetchQuery(layoutQuery(3)).catch(() => {});
    await setChannelLayout(client, 3, layout);
    answer(null);
    await older;
    await new Promise((resolve) => setTimeout(resolve));
    expect(client.getQueryData(layoutQuery(3).queryKey)).toEqual(layout);
  });
});
