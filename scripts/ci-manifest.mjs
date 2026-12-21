// The publish job of .github/workflows/release.yml: joins the latest.json each build job wrote for its platform into the
// one manifest the release carries, after checking that every installed SideKick would accept it.
// Usage: node scripts/ci-manifest.mjs [--unsigned] <out.json> <fragment.json>...
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mergeManifest } from "./manifest.mjs";
import { publicKeyFromUpdater, signingKeyError } from "./signing.mjs";

/** The [platform, asset] entries of one fragment: Windows in the top-level fields, every other platform in `platforms`. */
function entries(fragment) {
  const list = Object.entries(fragment.platforms ?? {});
  if (fragment.url) list.unshift(["windows", { url: fragment.url, signature: fragment.signature }]);
  return list;
}

/**
 * One manifest from the build jobs' fragments. Throws when they describe different versions, when the Windows entry is
 * missing (Windows builds from before Linux support cannot read a manifest without it) or, unless `unsigned`, when a
 * signature was made with another key than `publicKey`.
 */
export function mergeFragments(fragments, publicKey, { unsigned }) {
  const versions = [...new Set(fragments.map((fragment) => fragment.version))];
  if (versions.length !== 1) throw new Error(`The build jobs made different versions: ${versions.join(", ")}`);
  const [version] = versions;
  const all = fragments.flatMap(entries);
  if (!all.some(([platform]) => platform === "windows")) throw new Error(`Release ${version} has no Windows entry`);
  if (!unsigned) {
    for (const [platform, asset] of all) {
      const error = signingKeyError(asset.signature, publicKey);
      if (error) throw new Error(`${platform}: ${error}`);
    }
  }
  // Windows first, as mergeManifest keeps the other platforms of the same version.
  all.sort(([a], [b]) => (a === "windows" ? -1 : b === "windows" ? 1 : 0));
  const notes = fragments[0].notes;
  return all.reduce((manifest, [platform, asset]) => mergeManifest(manifest, { version, notes, platform, asset }), null);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const unsigned = args.includes("--unsigned");
  const [out, ...paths] = args.filter((arg) => arg !== "--unsigned");
  try {
    const root = join(import.meta.dirname, "..");
    const publicKey = publicKeyFromUpdater(readFileSync(join(root, "src-tauri", "src", "updater.rs"), "utf8"));
    const fragments = paths.map((path) => JSON.parse(readFileSync(path, "utf8")));
    writeFileSync(out, JSON.stringify(mergeFragments(fragments, publicKey, { unsigned }), null, 2) + "\n");
    console.log(`Wrote ${out} for ${fragments[0].version}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
