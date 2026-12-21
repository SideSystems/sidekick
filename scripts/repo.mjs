// The GitHub repository that holds the releases: installers, latest.json and changelogs.
// Every installed SideKick only accepts updates from the URLs compiled into src-tauri/src/updater.rs, so this must match them.
export const RELEASES_REPO = "AnakUn69/sidekick-releases";

// Where every SideKick released before the move to SideSystems/sidekick looks for updates. Stable releases are mirrored there
// (scripts/mirror.mjs) until MIRROR_UNTIL, so users who update late still reach a version that knows the new repository.
export const LEGACY_RELEASES_REPO = "AnakUn69/sidekick-releases";
export const MIRROR_UNTIL = "2027-06-30";

// SideKick Nightly updates from the rolling `nightly` prerelease here (NIGHTLY_* in src-tauri/src/updater.rs).
export const NIGHTLY_REPO = "SideSystems/sidekick";

/** The URL each updater constant must hold for `repo`. */
function expectedUrls(repo) {
  return {
    MANIFEST_URL: `https://github.com/${repo}/releases/latest/download/latest.json`,
    RELEASES_URL: `https://api.github.com/repos/${repo}/releases?per_page=30`,
    DOWNLOAD_PREFIX: `https://github.com/${repo}/releases/download/`,
    RELEASE_PAGE_PREFIX: `https://github.com/${repo}/releases/tag/v`,
  };
}

/** One message per URL constant in updater.rs (`updaterSource`) that does not point to `repo`. Empty when all match. */
export function updaterUrlErrors(updaterSource, repo) {
  return urlErrors(updaterSource, expectedUrls(repo));
}

/** The same for the NIGHTLY_* constants and the nightly repository. */
export function nightlyUrlErrors(updaterSource, repo) {
  const base = `https://github.com/${repo}/releases`;
  return urlErrors(updaterSource, {
    NIGHTLY_MANIFEST_URL: `${base}/download/nightly/latest.json`,
    NIGHTLY_DOWNLOAD_PREFIX: `${base}/download/nightly/`,
    NIGHTLY_RELEASE_PAGE: `${base}/tag/nightly`,
  });
}

function urlErrors(updaterSource, expected) {
  return Object.entries(expected).flatMap(([name, url]) => {
    const actual = new RegExp(`const ${name}: &str = "([^"]*)";`).exec(updaterSource)?.[1];
    return actual === url ? [] : [`${name} in src-tauri/src/updater.rs is ${actual ?? "missing"}, expected ${url}`];
  });
}
