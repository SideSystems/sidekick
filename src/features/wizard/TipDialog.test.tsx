import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TipCard } from "./TipDialog";

const markup = (note?: string) =>
  renderToStaticMarkup(
    <TipCard
      eyebrow="How to"
      title="Two streams"
      text="Drag one."
      steps={["Grab", "Drag", "Let go"]}
      step={1}
      note={note}
      onClose={() => undefined}
    >
      <i>demo</i>
    </TipCard>,
  );

describe("TipCard", () => {
  it("is a dialog named by its title that Escape reaches before the page", () => {
    const html = markup();
    expect(html).toContain('role="dialog"');
    expect(html).toContain("data-escape-layer");
    expect(html).toContain('aria-label="Two streams"');
    expect(html).toContain("<i>demo</i>");
  });

  it("lights only the step the demo is on", () => {
    const steps = markup().match(/<li.*?<\/li>/g) ?? [];
    expect(steps.map((step) => step.includes("bg-signal-soft"))).toEqual([false, true, false]);
  });

  it("has a note only when given one", () => {
    expect(markup()).not.toContain("Green dot");
    expect(markup("Green dot")).toContain("Green dot");
  });
});
