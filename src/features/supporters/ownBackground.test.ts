import { describe, expect, it } from "vitest";
import { cover, kindOf, MAX_INPUT, toBackground } from "./ownBackground";

const bytes = (...parts: (string | number)[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "number" ? [part] : [...part].map((c) => c.charCodeAt(0)))));

describe("the kind of a chosen file", () => {
  it("is read from its first bytes", () => {
    expect(kindOf(bytes("GIF89a", 0, 0, 0, 0, 0, 0))).toBe("gif");
    expect(kindOf(bytes("RIFF", 9, 9, 9, 9, "WEBP"))).toBe("webp");
    expect(kindOf(bytes(0x89, "PNG", 13, 10, 26, 10, 0, 0, 0, 0))).toBe("png");
    expect(kindOf(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0))).toBe("jpg");
    expect(kindOf(bytes(0, 0, 0, 24, "ftypisom"))).toBe("mp4");
    expect(kindOf(bytes(0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0))).toBe("webm");
  });

  it("is unknown for anything else", () => {
    for (const other of [bytes(), bytes("<svg xmlns="), bytes("RIFF", 9, 9, 9, 9, "WAVE"), bytes("%PDF-1.7 abcd")])
      expect(kindOf(other)).toBeNull();
  });
});

it("fills the card without stretching the picture", () => {
  expect(cover(1140, 856)).toEqual([0, 0, 570, 428]);
  const [x, y, width, height] = cover(1000, 1000);
  expect([width, height]).toEqual([570, 570]);
  expect([x, y]).toEqual([0, -71]);
});

it("refuses a file that is too large or of another kind before reading it as a picture", async () => {
  const refusal = (file: Blob) => toBackground(file, () => {}).catch((error: { problem: string }) => error.problem);
  expect(await refusal(new Blob([new Uint8Array(MAX_INPUT + 1)]))).toBe("too_large");
  expect(await refusal(new Blob(["GIF, says the name only"]))).toBe("wrong_type");
});
