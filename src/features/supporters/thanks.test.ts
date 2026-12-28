import { expect, it } from "vitest";
import { DEFAULT_LOOK } from "./looks";
import type { MySupport } from "./mySupport";
import { withMe } from "./Thanks";

const other = { name: "Modrak", tier: 2, palette: "ocean", nameStyle: "solid", since: "2026-03-02", days: 300 };
const list = { total: 1, people: [other] };
const me = {
  activeUntil: 1,
  totalDays: 30,
  since: Date.UTC(2026, 10, 29, 10),
  look: DEFAULT_LOOK,
  listed: true,
  badgeHidden: false,
} as MySupport;

it("shows me at once after I agree, before the server's list knows", () => {
  const shown = withMe(list, me, "NightOwl");
  expect(shown.total).toBe(2);
  expect(shown.people.map((p) => p.name)).toEqual(["Modrak", "NightOwl"]);
  expect(withMe(shown, me, "NightOwl")).toEqual(shown);
});

it("leaves me out at once when I take it back, hide my heart or stop supporting", () => {
  const shown = withMe(list, me, "NightOwl");
  for (const change of [{ listed: false }, { badgeHidden: true }, { activeUntil: null }]) {
    expect(withMe(shown, { ...me, ...change }, "NightOwl")).toEqual(list);
  }
});

it("says how long I support, and leaves out the days when I hide them", () => {
  const mine = (look: MySupport["look"]) => withMe(list, { ...me, look }, "NightOwl").people[1];
  expect(mine({ ...DEFAULT_LOOK, showDays: true })).toMatchObject({ since: "2026-11-29", days: 30 });
  expect(mine({ ...DEFAULT_LOOK, showDays: false })).toMatchObject({ since: "2026-11-29", days: null });
});
