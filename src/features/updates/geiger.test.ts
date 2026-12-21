import { describe, expect, it } from "vitest";
import { rng } from "@/app/starSky";
import { geigerWav } from "./geiger";

describe("the Geiger counter", () => {
  it("is a WAV of the length asked for, with clicks in it", async () => {
    const wav = geigerWav(2, () => 20, rng(4));
    expect(wav.size).toBe(44 + 2 * 22050 * 2);
    const data = new Int16Array((await wav.arrayBuffer()).slice(44));
    expect(data.some((v) => Math.abs(v) > 3000)).toBe(true);
  });
});
