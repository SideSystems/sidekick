import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, WIDGETS, removeWidget, widgetIds } from "./layoutTree";
import { withNewWidgets } from "./modDashLayout";

const all = WIDGETS.map((w) => w.id);
const before = all.filter((id) => id !== "unbans" && id !== "stats");

describe("withNewWidgets", () => {
  it("puts a widget added to the app since the layout was saved into it", () => {
    const saved = removeWidget(DEFAULT_LAYOUT, "unbans")!;
    expect(widgetIds(saved)).not.toContain("unbans");
    expect(widgetIds(withNewWidgets(saved, before))).toContain("unbans");
  });

  it("leaves out one the user hid after it was known", () => {
    const saved = removeWidget(DEFAULT_LAYOUT, "unbans")!;
    expect(widgetIds(withNewWidgets(saved, all))).not.toContain("unbans");
  });

  it("adds it beside the rest when the redemptions are hidden too", () => {
    const saved = removeWidget(removeWidget(DEFAULT_LAYOUT, "unbans"), "redemptions")!;
    const ids = widgetIds(withNewWidgets(saved, before));
    expect(ids).toContain("unbans");
    expect(ids).not.toContain("redemptions");
  });
});
