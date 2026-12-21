// Builds latest.json for the in-app updater (src-tauri/src/updater.rs).
// Windows and Linux are released from different machines, so each run adds its own platform to the manifest
// the other run may already have published for the same version.

/**
 * Whether a Linux release may be published on top of `published` (latest.json of release v<version>, or null).
 * Windows builds from before Linux support require the top-level `url` / `signature`: a manifest without them makes
 * their update check fail, so the Windows build of a version has to be published before the Linux one.
 */
export function canPublishLinux(published, version) {
  return published?.version === version && typeof published.url === "string" && published.url !== "";
}

/**
 * Windows reads the top-level `url` / `signature` (older Windows builds only know those fields), Linux reads
 * `platforms["linux-x86_64"]`. The other platform's entry survives only when it belongs to the same version:
 * an entry from an older version would offer users a different version than `version` claims.
 */
export function mergeManifest(existing, { version, notes, platform, asset }) {
  const same = existing?.version === version;
  const manifest = {
    version,
    notes,
    url: same ? existing.url : undefined,
    signature: same ? existing.signature : undefined,
    platforms: same ? { ...existing.platforms } : {},
  };
  if (platform === "windows") {
    manifest.url = asset.url;
    manifest.signature = asset.signature;
  } else {
    manifest.platforms[platform] = asset;
  }
  return manifest;
}
