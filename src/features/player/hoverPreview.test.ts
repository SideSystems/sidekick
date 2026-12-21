import { describe, expect, it } from "vitest";
import { hoverPreviewDelayMs, hoverPreviewHlsOptions } from "./HoverPreview";

describe("hoverPreviewDelayMs", () => {
  it("uses a slightly longer hover delay on Linux to avoid spinning up GStreamer pipelines on quick sweeps", () => {
    expect(hoverPreviewDelayMs("linux")).toBeGreaterThanOrEqual(500);
    expect(hoverPreviewDelayMs("linux")).toBeGreaterThan(hoverPreviewDelayMs("windows"));
  });

  it("keeps the 300 ms hover delay on Windows", () => {
    expect(hoverPreviewDelayMs("windows")).toBe(300);
  });
});

describe("hoverPreviewHlsOptions", () => {
  it("disables progressive partial appends on Linux", () => {
    expect(hoverPreviewHlsOptions("linux")).toMatchObject({ progressive: false });
  });

  it("leaves Windows options untouched", () => {
    expect(hoverPreviewHlsOptions("windows")).toEqual({});
  });
});
