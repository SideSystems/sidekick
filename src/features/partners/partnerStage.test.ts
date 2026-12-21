import { describe, expect, it } from "vitest";
import type { LiveStream } from "@/kick/types";
import { onStage, stageOrder } from "./partnerStage";

const partner = (kickUserId: number, name: string) => ({ kickUserId, name, slug: name.toLowerCase(), discordId: null });
const stream = (userId: number, viewers: number) => ({ userId, viewers }) as LiveStream;

describe("stageOrder", () => {
  it("puts live partners first by viewers, then the others by name", () => {
    const people = [partner(1, "Zed"), partner(2, "Small"), partner(3, "Adam"), partner(4, "Big"), partner(5, "Empty")];
    const order = stageOrder(people, [stream(2, 5), stream(4, 900), stream(5, 0)]);
    expect(order.map((p) => p.partner.name)).toEqual(["Big", "Small", "Empty", "Adam", "Zed"]);
    expect(order.map((p) => p.stream !== null)).toEqual([true, true, true, false, false]);
  });
});

describe("onStage", () => {
  const people = [1, 2, 3, 4, 5].map((id) => partner(id, `P${id}`));
  const names = (streams: LiveStream[]) => onStage(stageOrder(people, streams)).map((p) => p.partner.name);
  it("shows the three most watched live partners", () => {
    expect(names([stream(1, 1), stream(2, 2), stream(3, 3), stream(4, 4)])).toEqual(["P4", "P3", "P2"]);
  });
  it("doesn't fill up with offline ones while somebody streams", () => {
    expect(names([stream(5, 9)])).toEqual(["P5"]);
  });
  it("shows the first partners when nobody streams", () => {
    expect(names([])).toEqual(["P1", "P2", "P3"]);
  });
});
