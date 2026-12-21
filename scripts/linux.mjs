// Linux packaging for scripts/release.mjs.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const IMAGE = "sidekick-appimage";

/**
 * The largest AppImage the in-app updater downloads: mirrors `MAX_APPIMAGE_BYTES` in src-tauri/src/updater.rs.
 * A release over it would be refused by every installed AppImage, so the build fails instead.
 */
export const LINUX_UPDATE_MAX_BYTES = 512 * 1024 * 1024;

/** Why an AppImage of `size` bytes cannot be released, or null when the updater can install it. */
export function appImageSizeError(size) {
  if (size <= LINUX_UPDATE_MAX_BYTES) return null;
  const mib = (bytes) => `${Math.ceil(bytes / 1024 / 1024)} MiB`;
  return (
    `The AppImage is ${mib(size)}, over the updater's ${mib(LINUX_UPDATE_MAX_BYTES)} limit, so installed AppImages could not update to it. ` +
    "Make it smaller, or raise MAX_APPIMAGE_BYTES in src-tauri/src/updater.rs and LINUX_UPDATE_MAX_BYTES in scripts/linux.mjs together " +
    "(only builds that already have the new limit can install it)."
  );
}
// Variables build.rs bakes into the binary. Passed by name only (`-e NAME`), so docker reads the values from the
// environment we hand it and they never appear on a command line; an empty KICK_CLIENT_SECRET has to reach the
// container too, because it is what stops build.rs from taking the secret out of .env.local.
const BUILD_VARIABLES = [
  "KICK_CLIENT_ID",
  "KICK_AUTH_PROXY",
  "KICK_CLIENT_SECRET",
  "SIDEKICK_ZSTD_LEVEL",
  "SIDEKICK_CHANNEL",
  "SIDEKICK_BUILD",
];

const PACKER_SRC = "/usr/local/lib/sidekick/linuxdeploy-plugin-appimage.AppImage";
const PACKER_DST = "/tmp/.cache/tauri/linuxdeploy-plugin-appimage.AppImage";

function run(label, command, args, options) {
  console.log(`\n== ${label}`);
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0) {
    // Set when the command could not be started at all (e.g. docker not installed), which leaves no output
    // of its own.
    if (result.error) console.error(result.error.message);
    console.error(`\n${label} failed.`);
    process.exit(result.status ?? 1);
  }
}

/** Why docker cannot build right now (e.g. Docker Desktop not started), or null when it can. */
export function dockerError() {
  const result = spawnSync("docker", ["info"], { stdio: "ignore" });
  if (result.status === 0) return null;
  return result.error
    ? `Docker is not installed (${result.error.message}); the AppImage is built in a container.`
    : "Docker is not running: start Docker Desktop (Linux containers), the AppImage is built in a container.";
}

function docker(label, args, env) {
  run(label, "docker", args, { env });
}

/**
 * Arguments for `docker run` when building the AppImage inside the Ubuntu 24.04 container. `config` lists extra Tauri
 * config files (repo-relative, e.g. the Nightly overlay) merged into the build.
 */
export function dockerRunArgs({ root, cargoCache, tauriCache, env, config = [], uid = process.getuid?.(), gid = process.getgid?.() }) {
  const passed = BUILD_VARIABLES.filter((name) => env[name] !== undefined).flatMap((name) => ["-e", name]);
  // Use the fast `mold` linker inside the container unless the caller explicitly passed their own RUSTFLAGS.
  const rustflags = env.RUSTFLAGS !== undefined ? ["-e", "RUSTFLAGS"] : ["-e", "RUSTFLAGS=-C link-arg=-fuse-ld=mold"];
  const buildCommand = [
    // Install our fast zstd level-6 + static FUSE3 runtime plugin before Tauri checks the cache, replacing
    // appimagetool's slow default zstd level-15 compression while keeping Tauri's linuxdeploy/gtk/gstreamer pipeline.
    `cp ${PACKER_SRC} ${PACKER_DST}`,
    `exec tauri build --bundles appimage --config '{"build":{"beforeBuildCommand":""}}'${config.map((path) => ` --config ${path}`).join("")}`,
  ].join(" && ");
  return [
    "run",
    "--rm",
    // Only Linux hosts own bind-mounted files by uid (Docker Desktop on Windows has neither getuid nor the problem).
    ...(uid != null && gid != null ? ["--user", `${uid}:${gid}`] : []),
    "-v",
    `${root}:/src`,
    "-v",
    `${cargoCache}:/cache/cargo`,
    // Keep linuxdeploy and GTK plugin across builds instead of re-downloading on every release.
    "-v",
    `${tauriCache}:/tmp/.cache/tauri`,
    "-w",
    "/src",
    "-e",
    "HOME=/tmp",
    "-e",
    "CARGO_HOME=/cache/cargo",
    // Separate from the host's target/: objects built against the host's newer glibc must not be reused here.
    "-e",
    "CARGO_TARGET_DIR=/src/src-tauri/target/noble",
    // linuxdeploy is itself an AppImage, and containers have no FUSE to mount it.
    "-e",
    "APPIMAGE_EXTRACT_AND_RUN=1",
    // Cargo already strips `sidekick` (`strip = true`) and Ubuntu's system `.so` files are already stripped.
    "-e",
    "NO_STRIP=true",
    ...rustflags,
    ...passed,
    IMAGE,
    "sh",
    "-c",
    buildCommand,
  ];
}

/**
 * Builds the AppImage inside Ubuntu 24.04 LTS (scripts/linux/appimage.Dockerfile), because a binary links against the
 * glibc it was built with: built on a rolling distribution it would refuse to start on older ones, while 24.04 ships
 * modern GStreamer 1.24 and WebKitGTK 4.1 (Skia).
 * The frontend must already be built (`pnpm build` on the host), so the container needs no pnpm.
 * Returns the path of the AppImage.
 */
export function buildAppImage({ root, version, env, config = [], product = "SideKick" }) {
  // The container installs the same Tauri CLI as the host's package.json.
  const cli = JSON.parse(readFileSync(join(root, "node_modules", "@tauri-apps", "cli", "package.json"), "utf8")).version;
  docker(
    "Preparing the AppImage build image",
    [
      "build",
      "-t",
      IMAGE,
      "--build-arg",
      `TAURI_CLI_VERSION=${cli}`,
      "-f",
      join(root, "scripts", "linux", "appimage.Dockerfile"),
      join(root, "scripts", "linux"),
    ],
    env,
  );

  // Cargo's registry/git checkouts and Tauri's linuxdeploy tools survive between runs here; created up front so docker
  // does not create them as root.
  const cacheRoot = join(homedir(), ".cache", "sidekick-noble");
  const cargoCache = join(cacheRoot, "cargo");
  const tauriCache = join(cacheRoot, "tauri");
  mkdirSync(cargoCache, { recursive: true });
  mkdirSync(tauriCache, { recursive: true });
  docker(`Building the AppImage ${version}`, dockerRunArgs({ root, cargoCache, tauriCache, env, config }), env);

  return join(root, "src-tauri", "target", "noble", "release", "bundle", "appimage", `${product}_${version}_amd64.AppImage`);
}
