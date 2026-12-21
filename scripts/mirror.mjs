// The mirror job of .github/workflows/release.yml: SideKick builds from before the move only accept updates whose URLs start
// with the old repository's download prefix, so each stable release is also uploaded there with a latest.json that points to
// those copies. The signatures stay valid: they sign the file, not its URL.
// Usage: node scripts/mirror.mjs <latest.json> <out.json>   (prints "skip" when there is nothing to mirror)
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { LEGACY_RELEASES_REPO, MIRROR_UNTIL, RELEASES_REPO } from "./repo.mjs";

const downloads = (repo) => `https://github.com/${repo}/releases/download/`;

/** Whether a release published to `releasesRepo` on `today` is mirrored to the old repository. */
export function mirrorActive(releasesRepo, today) {
  return releasesRepo !== LEGACY_RELEASES_REPO && today.toISOString().slice(0, 10) <= MIRROR_UNTIL;
}

/** A copy of `manifest` whose download URLs point to `toRepo` instead of `fromRepo`. Throws on any other URL. */
export function mirrorManifest(manifest, fromRepo, toRepo) {
  const move = (url) => {
    if (!url.startsWith(downloads(fromRepo))) throw new Error(`${url} is not a download of ${fromRepo}`);
    return downloads(toRepo) + url.slice(downloads(fromRepo).length);
  };
  const platforms = Object.fromEntries(
    Object.entries(manifest.platforms ?? {}).map(([platform, asset]) => [platform, { ...asset, url: move(asset.url) }]),
  );
  return { ...manifest, ...(manifest.url ? { url: move(manifest.url) } : {}), platforms };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, out] = process.argv.slice(2);
  if (!mirrorActive(RELEASES_REPO, new Date())) {
    console.log("skip");
  } else {
    try {
      const manifest = JSON.parse(readFileSync(input, "utf8"));
      writeFileSync(out, JSON.stringify(mirrorManifest(manifest, RELEASES_REPO, LEGACY_RELEASES_REPO), null, 2) + "\n");
      console.log("mirror");
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
  }
}
