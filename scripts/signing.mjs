// Checks for scripts/release.mjs that the updater will accept what it signed.

/**
 * The key id of a minisign public key or signature, as Tauri stores both: base64 of the minisign file. The line after the
 * "untrusted comment" holds base64 of the algorithm (2 bytes), the key id (8 bytes) and the key or signature. Returned as minisign
 * prints it (hex of the id read as a little-endian number), or null when `b64` is not such a file.
 */
export function minisignKeyId(b64) {
  const text = Buffer.from(b64.trim(), "base64").toString("utf8");
  const line = text.split("\n").find((l, i) => i > 0 && l.trim() !== "" && !l.startsWith("untrusted comment:"));
  if (!text.startsWith("untrusted comment:") || !line) return null;
  const bytes = Buffer.from(line.trim(), "base64");
  if (bytes.length < 10) return null;
  return Buffer.from(bytes.subarray(2, 10)).reverse().toString("hex").toUpperCase();
}

/** `PUBLIC_KEY` from src-tauri/src/updater.rs, the key every installed SideKick checks updates against. */
export function publicKeyFromUpdater(source) {
  const match = /const PUBLIC_KEY: &str = "([^"]+)";/.exec(source);
  if (!match) throw new Error("PUBLIC_KEY not found in src-tauri/src/updater.rs");
  return match[1];
}

/**
 * Why `signature` (the contents of a `.sig` file) would be refused by the updater built with `publicKey`, or null when its key
 * matches. A release signed with another key installs nowhere, and users only learn it from a failed update.
 */
export function signingKeyError(signature, publicKey) {
  const signed = minisignKeyId(signature);
  const expected = minisignKeyId(publicKey);
  if (!signed) return "The signature is not a minisign signature, so the updater would refuse it.";
  if (signed !== expected) {
    return (
      `The update was signed with key ${signed}, but the app checks updates against key ${expected} (PUBLIC_KEY in src-tauri/src/updater.rs). ` +
      "Sign with the release key (TAURI_SIGNING_PRIVATE_KEY_PATH, default ~/.tauri/sidekick.key)."
    );
  }
  return null;
}
