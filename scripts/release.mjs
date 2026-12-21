// Builds the app and drops it into release/:
//   Windows: the installer SideKick_<version>_Setup.exe and the Linux AppImage (needs Docker Desktop running).
//   Linux:   only the portable SideKick_<version>_amd64.AppImage.
// The AppImage is always built in Docker, see scripts/linux.mjs.
// Usage: pnpm release [--platform windows|linux] [--nightly] [--publish] [--unsigned] [--no-proxy] [--notes="..."]
// --platform builds only that platform (the CI release jobs use it). --unsigned skips signing (CI dry runs without the key).
// --nightly builds SideKick Nightly (src-tauri/tauri.nightly.conf.json) as <version>-nightly.<date>.<run>; the nightly
// workflow publishes it, so it cannot be combined with --publish.
//
// Releases never contain the Kick client secret: the app talks to the token proxy in server/.
// That needs KICK_CLIENT_ID, KICK_AUTH_PROXY and TWITCH_CLIENT_ID (src-tauri/.env.local or the environment).
// `pnpm release --publish` also creates the GitHub release (see below). `pnpm release --no-proxy` makes a private build that talks to Kick directly (secret NOT stripped).
//
// A Linux machine can also release the AppImage on its own into the same GitHub release: latest.json is merged with the one
// already published for this version (scripts/manifest.mjs), so the second run keeps the first run's platform.
// Publish Windows first: Windows builds from before Linux support fail their update check on a latest.json without
// the top-level url, so `--publish` on Linux refuses to run until the Windows build of the version is published.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appImageSizeError, buildAppImage, dockerError } from "./linux.mjs";
import { canPublishLinux, mergeManifest } from "./manifest.mjs";
import { missingVariables, nightlyVersion, parseArgs, versionErrors } from "./release-checks.mjs";
import { NIGHTLY_REPO, RELEASES_REPO } from "./repo.mjs";
import { publicKeyFromUpdater, signingKeyError } from "./signing.mjs";

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const { noProxy, publish: publishing, unsigned, nightly } = args;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tauriBin = join(root, "node_modules", ".bin", "tauri");

function run(label, command, args, cwd, env = process.env) {
  console.log(`\n== ${label}`);
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: true, env });
  if (result.status !== 0) {
    console.error(`\n${label} failed.`);
    process.exit(result.status ?? 1);
  }
}

function envFile() {
  const values = {};
  try {
    const text = readFileSync(join(root, "src-tauri", ".env.local"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      if (line.trim().startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq > 0)
        values[line.slice(0, eq).trim()] = line
          .slice(eq + 1)
          .trim()
          .replace(/^["']|["']$/g, "");
    }
  } catch {
    // no .env.local: only the environment counts
  }
  return values;
}

const file = envFile();
const setting = (name) => process.env[name] ?? file[name] ?? "";
const secret = setting("KICK_CLIENT_SECRET");

for (const name of missingVariables(noProxy, setting)) {
  console.error(`${name} is missing (src-tauri/.env.local). See server/README.md, or use --no-proxy.`);
  process.exit(1);
}
if (nightly && publishing) {
  console.error("--nightly cannot be published from here: .github/workflows/nightly.yml publishes nightly builds.");
  process.exit(1);
}
if (unsigned && publishing) {
  console.error("--unsigned cannot be published: every installed SideKick would refuse the update.");
  process.exit(1);
}

const version = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
const cargoVersion = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync(join(root, "src-tauri", "Cargo.toml"), "utf8"))?.[1];
const pkgVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const notesPath = join(root, "release-notes", `${version}.md`);
// In CI a disagreement stops the release before anything is built; locally it stays a warning, as it always was.
const { errors, warnings } = versionErrors({
  tag: !nightly && process.env.GITHUB_REF_TYPE === "tag" ? (process.env.GITHUB_REF_NAME ?? null) : null,
  tauri: version,
  cargo: cargoVersion,
  pkg: pkgVersion,
  hasNotes: nightly || existsSync(notesPath),
  strict: Boolean(process.env.CI),
});
for (const warning of warnings) console.warn(warning);
if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}

// The version in latest.json and the asset names. A nightly build compiles its date and run in (src-tauri/src/channel.rs).
// The nightly workflow sets SIDEKICK_BUILD once for all its jobs, so a run that crosses midnight keeps one version.
const givenBuild = process.env.SIDEKICK_BUILD;
if (nightly && givenBuild && !/^\d{8}\.\d+$/.test(givenBuild)) {
  console.error(`SIDEKICK_BUILD must look like 20270102.5, not ${givenBuild}.`);
  process.exit(1);
}
const releaseVersion = !nightly
  ? version
  : givenBuild
    ? `${version}-nightly.${givenBuild}`
    : nightlyVersion(version, new Date(), process.env.GITHUB_RUN_NUMBER ?? 0);
const channelEnv = nightly ? { SIDEKICK_CHANNEL: "nightly", SIDEKICK_BUILD: releaseVersion.slice(`${version}-nightly.`.length) } : {};
const nightlyConfig = nightly ? ["src-tauri/tauri.nightly.conf.json"] : [];
const assetPrefix = nightly ? "SideKick-Nightly" : "SideKick";

// An empty value wins over .env.local (build.rs only fills variables that are not set), so the secret cannot be baked in.
const appEnv = { ...process.env, ...(noProxy ? {} : { KICK_CLIENT_SECRET: "" }), ...channelEnv };
const out = join(root, "release");
const downloads = nightly
  ? `https://github.com/${NIGHTLY_REPO}/releases/download/nightly`
  : `https://github.com/${RELEASES_REPO}/releases/download/v${version}`;
const keyPath = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH ?? join(homedir(), ".tauri", "sidekick.key");

function assertNoSecret(binary) {
  if (!noProxy && secret && readFileSync(binary).includes(Buffer.from(secret))) {
    console.error("The client secret is inside the executable. Aborting.");
    process.exit(1);
  }
}

// Signs a file for the in-app updater (src-tauri/src/updater.rs) and returns the signature ("" with --unsigned).
// With TAURI_SIGNING_PRIVATE_KEY set (CI), the signer reads the key from it instead of a file.
function sign(label, target) {
  if (unsigned) return "";
  const key = process.env.TAURI_SIGNING_PRIVATE_KEY ? [] : ["-f", `"${keyPath}"`];
  run(label, tauriBin, ["signer", "sign", ...key, "-p", '""', `"${target}"`], root);
  return readFileSync(`${target}.sig`, "utf8").trim();
}

// Each build returns the platform key for latest.json, the updater's entry for it, and the files --publish uploads
// as [asset name, local path, content type] (latest.json is added last).
function buildWindows() {
  const config = nightlyConfig.flatMap((path) => ["--config", path]);
  run(`1/2 Building ${assetPrefix} ${releaseVersion}`, tauriBin, ["build", "--bundles", "nsis", ...config], root, appEnv);
  assertNoSecret(join(root, "src-tauri", "target", "release", "sidekick.exe"));

  run("2/2 Building the installer", tauriBin, ["build", "--no-bundle"], join(root, "installer"), { ...process.env, ...channelEnv });

  mkdirSync(out, { recursive: true });
  const name = `${assetPrefix}_${releaseVersion}_Setup.exe`;
  const target = join(out, name);
  copyFileSync(join(root, "installer", "src-tauri", "target", "release", "sidekick-setup.exe"), target);

  const signature = sign("Signing the installer", target);
  return {
    platform: "windows",
    asset: { url: `${downloads}/${name}`, signature },
    uploads: [[name, target, "application/vnd.microsoft.portable-executable"]],
  };
}

function buildLinux() {
  // The frontend is built here rather than in the container, which has no pnpm.
  run("Building the frontend", "pnpm", ["build"], root, appEnv);
  const product = nightly ? "SideKick Nightly" : "SideKick";
  const appImage = buildAppImage({ root, version, env: appEnv, config: nightlyConfig, product });
  assertNoSecret(join(root, "src-tauri", "target", "noble", "release", "sidekick"));
  const sizeError = appImageSizeError(statSync(appImage).size);
  if (sizeError) {
    console.error(sizeError);
    process.exit(1);
  }

  mkdirSync(out, { recursive: true });
  const name = `${assetPrefix}_${releaseVersion}_amd64.AppImage`;
  const target = join(out, name);
  // Unlink first so replacing a currently-running AppImage on Linux does not fail with ETXTBSY.
  rmSync(target, { force: true });
  copyFileSync(appImage, target);

  const signature = sign("Signing the AppImage", target);
  const uploads = [
    [name, target, "application/vnd.appimage"],
    [`${name}.sig`, `${target}.sig`, "text/plain"],
  ];
  return { platform: "linux-x86_64", asset: { url: `${downloads}/${name}`, signature }, uploads };
}

// latest.json as already published for this version by the other platform's run, or null if there is none yet.
async function publishedManifest() {
  try {
    const response = await fetch(`${downloads}/latest.json`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    // Publishing on top of a manifest we could not read would drop the other platform from the updater.
    if (publishing) {
      console.error(`Could not read the published latest.json (${error.message}). Aborting.`);
      process.exit(1);
    }
    console.warn(`Could not read the published latest.json (${error.message}); release/latest.json only describes this platform.`);
    return null;
  }
}

// Read before building, so a Linux publish that has to wait for Windows fails in seconds, not after the build.
// Every nightly is a new version, so there is nothing to merge with.
const published = nightly ? null : await publishedManifest();
// Without --platform, Windows builds both (the AppImage in Docker Desktop) and Linux builds only the AppImage.
const platforms = args.platform ? [args.platform] : process.platform === "linux" ? ["linux"] : ["windows", "linux"];
// A run without the Windows build: it may only publish on top of an already published Windows entry.
const linux = !platforms.includes("windows");
if (linux && publishing && !canPublishLinux(published, version)) {
  console.error(`Release v${version} has no Windows entry in latest.json yet: publish the Windows build of v${version} first.`);
  console.error("Windows builds from before Linux support cannot read a latest.json without it, so their update check would fail.");
  process.exit(1);
}
// Docker is checked up front so a stopped Docker Desktop fails now, not after the Windows build.
const noDocker = platforms.includes("linux") ? dockerError() : null;
if (noDocker) {
  console.error(noDocker);
  process.exit(1);
}
const builds = platforms.map((platform) => (platform === "windows" ? buildWindows() : buildLinux()));

// A release signed with any other key than the one compiled into the app is refused by every installed SideKick.
if (!unsigned) {
  const publicKey = publicKeyFromUpdater(readFileSync(join(root, "src-tauri", "src", "updater.rs"), "utf8"));
  const keyError = builds.map((build) => signingKeyError(build.asset.signature, publicKey)).find(Boolean);
  if (keyError) {
    console.error(`${keyError} Aborting.`);
    process.exit(1);
  }
}

// Notes: --notes="..." or release-notes/<version>.md (kept in the repo, one file per version).
function releaseNotes() {
  if (args.notes !== null) return args.notes;
  if (nightly) return "";
  try {
    return readFileSync(notesPath, "utf8").trim();
  } catch {
    return "";
  }
}
const notes = releaseNotes();
const manifest = builds.reduce(
  (merged, build) => mergeManifest(merged, { version: releaseVersion, notes, platform: build.platform, asset: build.asset }),
  published,
);
const manifestPath = join(out, "latest.json");
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
const manifestUpload = ["latest.json", manifestPath, "application/json"];
const binaries = builds.flatMap((build) => build.uploads);
const uploads = [...binaries, manifestUpload];
console.log(`\nReady: ${binaries.map(([, path]) => path).join(", ")}`);

// --publish: create the GitHub release in the releases repository (unless the other platform's run already did)
// and upload this platform's files.
// Needs a token that may write releases there: SIDEKICK_RELEASES_TOKEN (fine-grained, "Contents: read and write" on that repo only).
async function publish() {
  const token = setting("SIDEKICK_RELEASES_TOKEN");
  if (!token) {
    console.error("SIDEKICK_RELEASES_TOKEN is not set (src-tauri/.env.local). See the README, section Releasing a new version.");
    process.exit(1);
  }
  const api = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "sidekick-release",
  };

  let release;
  const existing = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/tags/v${version}`, { headers: api });
  if (existing.ok) {
    release = await existing.json();
    console.log(`Release v${version} exists, replacing this platform's files`);
  } else if (existing.status === 404) {
    const created = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases`, {
      method: "POST",
      headers: { ...api, "Content-Type": "application/json" },
      body: JSON.stringify({ tag_name: `v${version}`, name: `SideKick ${version}`, body: notes, draft: false, prerelease: false }),
    });
    if (!created.ok) {
      console.error(`Could not create the release (HTTP ${created.status}): ${await created.text()}`);
      process.exit(1);
    }
    release = await created.json();
  } else {
    console.error(`Could not look up release v${version} (HTTP ${existing.status}): ${await existing.text()}`);
    process.exit(1);
  }

  // GitHub refuses an upload whose name is taken, so an asset is deleted before its replacement goes up.
  async function remove(name) {
    const asset = (release.assets ?? []).find((a) => a.name === name);
    if (!asset) return;
    const removed = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/assets/${asset.id}`, {
      method: "DELETE",
      headers: api,
    });
    if (!removed.ok) {
      console.error(`Could not replace ${name} (HTTP ${removed.status}): ${await removed.text()}`);
      process.exit(1);
    }
    console.log(`Removed the old ${name}`);
  }
  async function upload([name, path, type]) {
    const response = await fetch(
      `https://uploads.github.com/repos/${RELEASES_REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
      {
        method: "POST",
        headers: { ...api, "Content-Type": type },
        body: readFileSync(path),
      },
    );
    if (response.ok) console.log(`Uploaded ${name}`);
    else console.error(`Uploading ${name} failed (HTTP ${response.status}): ${await response.text()}`);
    return response.ok;
  }

  // The old latest.json stays until every binary is up: clients keep finding an update manifest if an upload fails,
  // and a re-run still reads the other platform's entry from it.
  for (const [name] of binaries) await remove(name);
  for (const file of binaries) {
    if (!(await upload(file))) {
      console.error(`The release exists but is incomplete: ${release.html_url}`);
      process.exit(1);
    }
  }
  await remove(manifestUpload[0]);
  if (!(await upload(manifestUpload))) {
    console.error(
      `The release has no latest.json now, so update checks fail: attach ${manifestPath} (already merged) to ${release.html_url} by hand.`,
    );
    console.error("Do not re-run: a re-run would not find the other platform's entry any more and would drop it.");
    process.exit(1);
  }
  console.log(`\nPublished: ${release.html_url}`);
}

if (publishing) {
  await publish();
} else if (nightly) {
  console.log(`\nNightly ${releaseVersion} built; .github/workflows/nightly.yml publishes it.`);
} else {
  const files = uploads.map(([, path]) => `release/${path.slice(out.length + 1)}`).join(", ");
  if (linux && !canPublishLinux(published, version)) {
    // release/latest.json has no Windows entry yet, so attaching it now would break the update check of older Windows builds.
    console.log(
      `\nNot published. Publish the Windows build of v${version} first, then run again here with --publish (needs SIDEKICK_RELEASES_TOKEN).`,
    );
  } else {
    console.log(
      `\nNot published. Run again with --publish (needs SIDEKICK_RELEASES_TOKEN), or create release v${version} in https://github.com/${RELEASES_REPO} by hand and attach ${files}.`,
    );
  }
}
