import { describe, expect, it } from "vitest";
import { dayKey, mergeActivity, type Activity } from "./activity";

type Day = Activity["days"][string];
const day = (counts: Partial<Day>): Day => ({
  watch: {},
  categories: {},
  hours: {},
  messages: {},
  emotes: {},
  clips: {},
  multistream: {},
  pictures: {},
  ...counts,
});

describe("mergeActivity", () => {
  it("adds counts to the saved ones and keeps days and fields the new counts do not touch", () => {
    const saved: Activity = {
      days: {
        "2026-12-03": day({ watch: { nova: 60 } }),
        "2026-12-04": day({
          watch: { nova: 30 },
          categories: { Slots: 30 },
          hours: { "20": 30 },
          messages: { nova: 2 },
          multistream: { "2": 60 },
        }),
      },
    };
    const pending: Activity = {
      days: {
        "2026-12-04": day({
          watch: { nova: 15, "twitch:orbit": 45 },
          hours: { "20": 60 },
          emotes: { "7tv:xd": 1 },
          clips: { nova: 1 },
          multistream: { "2": 30 },
        }),
      },
    };
    const merged = mergeActivity(saved, pending);
    expect(merged.days["2026-12-03"]).toEqual(saved.days["2026-12-03"]);
    expect(merged.days["2026-12-04"]).toEqual(
      day({
        watch: { nova: 45, "twitch:orbit": 45 },
        categories: { Slots: 30 },
        hours: { "20": 90 },
        messages: { nova: 2 },
        emotes: { "7tv:xd": 1 },
        clips: { nova: 1 },
        multistream: { "2": 90 },
      }),
    );
    expect(saved.days["2026-12-04"]!.watch.nova).toBe(30);
  });

  it("names days by the local date", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
