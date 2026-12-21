// Checks for scripts/release.mjs that run before anything is built.

const PLATFORMS = ["windows", "linux"];

/** The command line of scripts/release.mjs. `platform` null builds what the machine builds by default. */
export function parseArgs(argv) {
  const at = argv.indexOf("--platform");
  const platform = at === -1 ? null : argv[at + 1];
  if (platform !== null && !PLATFORMS.includes(platform)) {
    throw new Error(`--platform must be ${PLATFORMS.join(" or ")}, not ${platform ?? "empty"}.`);
  }
  const notes = argv.find((arg) => arg.startsWith("--notes="));
  return {
    platform,
    publish: argv.includes("--publish"),
    noProxy: argv.includes("--no-proxy"),
    unsigned: argv.includes("--unsigned"),
    nightly: argv.includes("--nightly"),
    notes: notes ? notes.slice("--notes=".length) : null,
  };
}

/** The build variables a release needs but `setting` does not have. src-tauri/build.rs compiles them in. */
export function missingVariables(noProxy, setting) {
  if (noProxy) return [];
  return ["KICK_CLIENT_ID", "KICK_AUTH_PROXY", "TWITCH_CLIENT_ID"].filter((name) => !setting(name));
}

/**
 * Disagreements between the pushed tag (`v<version>` or null), the three version files and the release notes.
 * In CI (`strict`) they stop the release; on the maintainer's machine a version mismatch is only a warning.
 */
export function versionErrors({ tag, tauri, cargo, pkg, hasNotes, strict }) {
  const problems = [];
  if (cargo !== tauri || pkg !== tauri) {
    problems.push(`Version mismatch: tauri.conf.json ${tauri}, Cargo.toml ${cargo}, package.json ${pkg}`);
  }
  if (tag !== null && tag !== `v${tauri}`) problems.push(`The tag ${tag} does not match the version ${tauri} in tauri.conf.json`);
  if (!strict) return { errors: [], warnings: problems };
  if (!hasNotes) problems.push(`release-notes/${tauri}.md is missing`);
  return { errors: problems, warnings: [] };
}

/** The version of a nightly build: `<version>-nightly.<UTC yyyymmdd>.<run>`, which the Nightly updater compares. */
export function nightlyVersion(version, date, run) {
  const day = date.toISOString().slice(0, 10).replaceAll("-", "");
  return `${version}-nightly.${day}.${run}`;
}
