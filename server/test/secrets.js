import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

// This repository is public. Keys live only in Vercel's environment variables.
const SECRETS = [
  /\b[sr]k_(live|test)_[A-Za-z0-9]{16,}/, // Stripe
  /\bwhsec_[A-Za-z0-9+/=]{16,}/, // Stripe webhook
  /\bsb_secret_[A-Za-z0-9_-]{16,}/, // Supabase
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, // Supabase's older keys, and any other signed token
  /\b(SESSION_SECRET|[A-Z_]*CLIENT_SECRET|STRIPE_[A-Z_]*(KEY|SECRET)|SUPABASE_[A-Z_]*KEY)\s*[=:]\s*["'`]?[A-Za-z0-9+/_-]{24,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const holdsSecret = (text) => SECRETS.some((pattern) => pattern.test(text));

test("the check knows a key when it sees one", () => {
  const body = "a1B2c3D4".repeat(4);
  for (const key of [`sk_live_${body}`, `rk_test_${body}`, `whsec_${body}`, `sb_secret_${body}`, `SESSION_SECRET=${body}`]) {
    assert.ok(holdsSecret(key), key.slice(0, 12));
  }
  assert.ok(!holdsSecret("process.env.STRIPE_SECRET_KEY"));
});

test("no file in the repository holds a key", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  const found = files
    .split("\0")
    .filter(Boolean)
    .filter((file) => {
      const path = root + file;
      const info = statSync(path, { throwIfNoEntry: false });
      return info?.isFile() && info.size < 2_000_000 && holdsSecret(readFileSync(path, "utf8"));
    });
  // Names only: the message must not repeat the key.
  assert.deepEqual(found, []);
});
