import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { minisignKeyId, publicKeyFromUpdater, signingKeyError } from "./signing.mjs";
import { RELEASE_SIGNATURE, THROWAWAY_SIGNATURE } from "./signatures.fixture.mjs";

const publicKey = publicKeyFromUpdater(readFileSync(join(import.meta.dirname, "..", "src-tauri", "src", "updater.rs"), "utf8"));

describe("minisignKeyId", () => {
  test("reads the key id of a public key and of a signature", () => {
    expect(minisignKeyId(publicKey)).toBe("5F4F488C79C9FE2F");
    expect(minisignKeyId(RELEASE_SIGNATURE)).toBe("5F4F488C79C9FE2F");
    expect(minisignKeyId(THROWAWAY_SIGNATURE)).toBe("7CC33592C6D3BB03");
  });

  test("is null for something that is not a minisign file", () => {
    expect(minisignKeyId("not base64 at all")).toBeNull();
    expect(minisignKeyId("")).toBeNull();
  });
});

describe("signingKeyError", () => {
  test("accepts a signature made with the release key", () => {
    expect(signingKeyError(RELEASE_SIGNATURE, publicKey)).toBeNull();
  });

  test("names both key ids when another key signed", () => {
    const error = signingKeyError(THROWAWAY_SIGNATURE, publicKey);
    expect(error).toContain("7CC33592C6D3BB03");
    expect(error).toContain("5F4F488C79C9FE2F");
  });

  test("refuses a signature it cannot read", () => {
    expect(signingKeyError("garbage", publicKey)).not.toBeNull();
  });
});
