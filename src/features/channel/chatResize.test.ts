import { expect, it, vi } from "vitest";

vi.stubGlobal("window", Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: () => undefined }) }));
const { chatHeight } = await import("./chatResize");

it("gives the chat what a full-width video leaves", () => {
  expect(chatHeight(null, true, 96)).toBe("max(35cqh, 100cqh - 56.25cqw)");
  expect(chatHeight(null, false, 96)).toBe("max(35cqh, 100cqh - (100cqw - 24px) * 0.5625 - 108px)");
});

it("keeps the height the viewer dragged, without black bars in the theatre", () => {
  expect(chatHeight(0.5, false, 96)).toBe("50cqh");
  expect(chatHeight(0.5, true, 96)).toBe("max(50cqh, 100cqh - 56.25cqw)");
});
