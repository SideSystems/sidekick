import { expect, it } from "vitest";
import { withModerators } from "./team";

const row = (name: string, role = "Moderator") => ({ name, role });

it("adds the moderators who are not in the team yet and keeps what was written", () => {
  expect(withModerators([row("NightOwl", "Boss"), row("", "")], ["nightowl", "mossy"], "Moderator", 12)).toEqual({
    rows: [row("NightOwl", "Boss"), row("mossy")],
    left: 0,
  });
});

it("says how many did not fit", () => {
  expect(withModerators([row("a")], ["b", "c", "d"], "Moderator", 3)).toEqual({ rows: [row("a"), row("b"), row("c")], left: 1 });
});
