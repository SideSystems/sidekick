import { describe, expect, it } from "vitest";
import { parseStoryboard, storyboardTile } from "./channelMedia";
import { applyGoalEvent, parseGoals } from "./goals";
import { parseKicksLeaderboards } from "./leaderboards";
import { parseChannelEvent } from "./events";

// Shapes from kick.com and web.kick.com on 2026-12-01, trimmed.
describe("parseStoryboard", () => {
  const raw = {
    available_intervals_secs: [10, 60, 300],
    count: 535,
    interval_secs: 10,
    renditions: [
      {
        columns: 5,
        rows: 5,
        rendition: "lowest",
        tile: { width: 160, height: 90 },
        sheets: Array.from(
          { length: 22 },
          (_, i) => `https://web.kick.com/api/v1/videos/01a2/storyboards/lowest/10s/${i * 25}-${i * 25 + 25}.jpg`,
        ),
      },
    ],
  };

  it("reads the sheets and finds the tile for a time", () => {
    const board = parseStoryboard(raw)!;
    expect(board).toMatchObject({ intervalSecs: 10, count: 535, columns: 5, rows: 5, tileWidth: 160, tileHeight: 90 });
    expect(storyboardTile(board, 0)).toEqual({ sheet: board.sheets[0], column: 0, row: 0 });
    // 26th tile (index 26): second sheet, row 0, column 1.
    expect(storyboardTile(board, 265)).toEqual({ sheet: board.sheets[1], column: 1, row: 0 });
    expect(storyboardTile(board, 99_999)?.sheet).toBe(board.sheets[21]);
  });

  it("refuses sheets off Kick's hosts", () => {
    expect(parseStoryboard({ ...raw, renditions: [{ ...raw.renditions[0], sheets: ["https://evil.example/a.jpg"] }] })).toBeNull();
    expect(parseStoryboard({})).toBeNull();
  });
});

describe("parseGoals", () => {
  it("keeps active goals of known types", () => {
    const goal = {
      id: "chgoal_01M715",
      type: "followers",
      status: "active",
      target_value: 219863,
      current_value: 204247,
      end_date: null,
    };
    expect(parseGoals([goal, { ...goal, id: "x", status: "achieved" }, { ...goal, id: "y", type: "views" }])).toEqual([
      { id: "chgoal_01M715", type: "followers", current: 204247, target: 219863, endsAt: null },
    ]);
    expect(parseGoals(null)).toEqual([]);
  });
});

describe("parseKicksLeaderboards", () => {
  it("reads the KICKs boards like the sub boards", () => {
    const boards = parseKicksLeaderboards({
      data: {
        kicks_gifts_lifetime: [
          { quantity: 25000, user_id: 2, username: "b" },
          { quantity: 50001, user_id: 1, username: "a" },
        ],
        kicks_gifts_lifetime_enabled: true,
        kicks_gifts_month: [],
        kicks_gifts_month_enabled: false,
        kicks_gifts_week: [],
        kicks_gifts_week_enabled: true,
      },
      message: "Success",
    });
    expect(boards.allTime.map((g) => g.username)).toEqual(["a", "b"]);
    expect(boards.enabled).toEqual({ week: true, month: false, allTime: true });
  });
});

describe("parseChannelEvent", () => {
  it("reads the channel's event, or null", () => {
    const event = parseChannelEvent({
      data: {
        id: "01a132f4",
        slug: "mystery-town-rp",
        title: "MYSTERY TOWN RP",
        phase: "live",
        is_draft: false,
        assets: { thumbnail: "https://content.kick.com/public/events/thumbnails/x.png" },
      },
      message: "success",
    });
    expect(event).toMatchObject({ slug: "mystery-town-rp", title: "MYSTERY TOWN RP", phase: "live" });
    expect(event?.logoUrl).toContain("content.kick.com");
    expect(parseChannelEvent({ data: null, message: "success" })).toBeNull();
  });
});

describe("applyGoalEvent", () => {
  const goal = { id: "g1", type: "followers", status: "active", target_value: 100, current_value: 10, end_date: null };
  it("adds, moves and drops goals from realtime events", () => {
    const added = applyGoalEvent([], goal);
    expect(added).toEqual([{ id: "g1", type: "followers", current: 10, target: 100, endsAt: null }]);
    expect(applyGoalEvent(added, { ...goal, current_value: 42 })?.[0]?.current).toBe(42);
    expect(applyGoalEvent(added, { ...goal, status: "achieved" })).toEqual([]);
    expect(applyGoalEvent(added, { nonsense: true })).toBe(added);
  });
});
