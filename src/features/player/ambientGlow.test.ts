import { describe, expect, it } from "vitest";
import { ambientSampling, ambientSupported } from "./AmbientGlow";

describe("ambientSupported", () => {
  it("disables video-to-canvas ambient sampling on Linux to prevent WebKitGTK/GstGL NVIDIA EGL SIGFPE crashes", () => {
    expect(ambientSupported("linux")).toBe(false);
    expect(ambientSupported("windows")).toBe(true);
  });
});

describe("ambientSampling", () => {
  it("samples gently on Linux to avoid frequent video-to-canvas readbacks", () => {
    const linux = ambientSampling("linux");
    const windows = ambientSampling("windows");
    expect(linux.intervalMs).toBeGreaterThanOrEqual(400);
    expect(linux.intervalMs).toBeGreaterThan(windows.intervalMs);
    expect(linux.blendAlpha).toBeGreaterThan(windows.blendAlpha);
  });

  it("keeps the fast sampling cadence on Windows", () => {
    expect(ambientSampling("windows")).toEqual({ intervalMs: 120, blendAlpha: 0.18 });
    expect(ambientSampling("windows", false)).toEqual({ intervalMs: 120, blendAlpha: 0.18 });
  });

  it("throttles further when unfocused on Linux because Wayland rarely marks covered windows hidden", () => {
    const focused = ambientSampling("linux", true);
    const unfocused = ambientSampling("linux", false);
    expect(unfocused.intervalMs).toBeGreaterThanOrEqual(2000);
    expect(unfocused.intervalMs).toBeGreaterThan(focused.intervalMs);
    expect(unfocused.blendAlpha).toBeGreaterThanOrEqual(focused.blendAlpha);
  });
});
