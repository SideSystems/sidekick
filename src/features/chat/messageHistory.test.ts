import { describe, expect, it } from "vitest";
import { MessageHistory } from "./messageHistory";

describe("MessageHistory", () => {
  it("walks back through sent messages and returns to the draft", () => {
    const h = new MessageHistory();
    h.push("first");
    h.push("second");
    expect(h.up("draft")).toBe("second");
    expect(h.up("second")).toBe("first");
    expect(h.up("first")).toBeNull();
    expect(h.down()).toBe("second");
    expect(h.down()).toBe("draft");
    expect(h.down()).toBeNull();
  });

  it("skips empty and repeated messages", () => {
    const h = new MessageHistory();
    h.push("gg");
    h.push("gg");
    h.push("  ");
    expect(h.up("")).toBe("gg");
    expect(h.up("gg")).toBeNull();
  });

  it("starts over after typing", () => {
    const h = new MessageHistory();
    h.push("a");
    h.push("b");
    h.up("");
    h.up("b");
    h.reset();
    expect(h.up("x")).toBe("b");
  });
});
