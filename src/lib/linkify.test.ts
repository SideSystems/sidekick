import { describe, expect, it } from "vitest";
import { linkify } from "./linkify";

describe("linkify", () => {
  it("finds bare URLs and e-mails", () => {
    expect(linkify("Contact:\ncontact@example.com")).toEqual([
      { kind: "text", text: "Contact:\n" },
      { kind: "link", text: "contact@example.com", url: "mailto:contact@example.com" },
    ]);
    expect(linkify("Tip at https://streamelements.com/pixelfox/tip.")).toEqual([
      { kind: "text", text: "Tip at " },
      { kind: "link", text: "https://streamelements.com/pixelfox/tip", url: "https://streamelements.com/pixelfox/tip" },
      { kind: "text", text: "." },
    ]);
  });

  it("reads markdown links", () => {
    expect(linkify("[My shop](https://shop.example/x) now")).toEqual([
      { kind: "link", text: "My shop", url: "https://shop.example/x" },
      { kind: "text", text: " now" },
    ]);
  });

  it("leaves non-https and markup as plain text", () => {
    expect(linkify("http://plain.example <b>x</b> [a](javascript:alert(1))")).toEqual([
      { kind: "text", text: "http://plain.example <b>x</b> [a](javascript:alert(1))" },
    ]);
  });
});
