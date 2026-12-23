import { Suspense } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { warmPage } from "./warmPage";

describe("warmPage", () => {
  it("suspends until warmed, then renders at once with its props", async () => {
    const Page = warmPage(() => Promise.resolve({ default: ({ slug }: { slug: string }) => <p>{slug}</p> }));
    const html = () =>
      renderToString(
        <Suspense fallback="waiting">
          <Page slug="nova" />
        </Suspense>,
      );
    expect(html()).toContain("waiting");
    await Page.warm();
    expect(html()).toContain("<p>nova</p>");
  });
});
