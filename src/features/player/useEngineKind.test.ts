import { describe, expect, it } from "vitest";
import { openFailure } from "./useEngineKind";

describe("openFailure", () => {
  it("costs only this player its mpv when the others hold every place", () => {
    // The refusal of `Players::admit` (src-tauri/src/native_player/players.rs).
    expect(openFailure("8 players are open already")).toBe("player");
  });

  it("is about the source otherwise", () => {
    expect(openFailure("this address is not allowed")).toBe("source");
    expect(openFailure("")).toBe("source");
  });
});
