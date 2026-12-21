import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { LINUX_UPDATE_MAX_BYTES, appImageSizeError, dockerRunArgs } from "./linux.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));

describe("appImageSizeError", () => {
  test("mirrors the updater's 512 MiB cap", () => {
    expect(LINUX_UPDATE_MAX_BYTES).toBe(512 * 1024 * 1024);
  });

  test("accepts an AppImage up to the cap", () => {
    expect(appImageSizeError(154_000_000)).toBeNull();
    expect(appImageSizeError(LINUX_UPDATE_MAX_BYTES)).toBeNull();
  });

  test("names the sizes when the AppImage is over the cap", () => {
    const error = appImageSizeError(LINUX_UPDATE_MAX_BYTES + 1);
    expect(error).toContain("512 MiB");
    expect(error).toContain("MAX_APPIMAGE_BYTES");
  });
});

describe("dockerRunArgs", () => {
  test("adds the given configs to the build and passes the channel variables", () => {
    const args = dockerRunArgs({
      root: "/repo",
      cargoCache: "/c",
      tauriCache: "/t",
      env: { SIDEKICK_CHANNEL: "nightly", SIDEKICK_BUILD: "20270102.5" },
      config: ["src-tauri/tauri.nightly.conf.json"],
    });
    expect(args[args.length - 1]).toContain("--config src-tauri/tauri.nightly.conf.json");
    expect(args).toContain("SIDEKICK_CHANNEL");
    expect(args).toContain("SIDEKICK_BUILD");
  });

  test("mounts persistent cargo and tauri caches, skips redundant stripping, enables mold, and installs the fast packer", () => {
    const args = dockerRunArgs({
      root: "/repo",
      cargoCache: "/home/u/.cache/sidekick-noble/cargo",
      tauriCache: "/home/u/.cache/sidekick-noble/tauri",
      env: { KICK_CLIENT_ID: "id", KICK_AUTH_PROXY: "https://proxy" },
      uid: 1000,
      gid: 1000,
    });
    expect(args).toContain("/home/u/.cache/sidekick-noble/cargo:/cache/cargo");
    expect(args).toContain("/home/u/.cache/sidekick-noble/tauri:/tmp/.cache/tauri");
    expect(args).toContain("RUSTFLAGS=-C link-arg=-fuse-ld=mold");
    expect(args).toContain("NO_STRIP=true");
    const cmd = args[args.length - 1];
    expect(cmd).toContain("/usr/local/lib/sidekick/linuxdeploy-plugin-appimage.AppImage");
    expect(cmd).toContain("/tmp/.cache/tauri/linuxdeploy-plugin-appimage.AppImage");
  });

  test("keeps user-supplied RUSTFLAGS instead of overwriting them", () => {
    const args = dockerRunArgs({
      root: "/repo",
      cargoCache: "/c/cargo",
      tauriCache: "/c/tauri",
      env: { RUSTFLAGS: "-C target-cpu=native" },
      uid: 1000,
      gid: 1000,
    });
    expect(args).not.toContain("RUSTFLAGS=-C link-arg=-fuse-ld=mold");
    const rustflagsIdx = args.indexOf("RUSTFLAGS");
    expect(rustflagsIdx).toBeGreaterThan(0);
    expect(args[rustflagsIdx - 1]).toBe("-e");
  });

  test("omits --user when uid/gid are unavailable (Windows Docker Desktop) and uses the container's global tauri CLI", () => {
    const args = dockerRunArgs({
      root: "C:\\repo",
      cargoCache: "C:\\cache\\cargo",
      tauriCache: "C:\\cache\\tauri",
      env: {},
      uid: null,
      gid: null,
    });
    expect(args).not.toContain("--user");
    const cmd = args[args.length - 1];
    expect(cmd).toContain("exec tauri build --bundles appimage");
    expect(cmd).not.toContain("node_modules/.bin/tauri");
  });
});

describe.skipIf(process.platform !== "linux")("pack-appimage.c", () => {
  test("implements the linuxdeploy plugin protocol and packs a zstd level-6 AppImage", () => {
    const dir = mkdtempSync(join(tmpdir(), "sidekick-pack-test-"));
    try {
      const bin = join(dir, "linuxdeploy-plugin-appimage.AppImage");
      const src = join(scriptsDir, "linux", "pack-appimage.c");
      const cc = spawnSync("gcc", ["-O2", "-Wall", "-Wextra", "-Werror", src, "-o", bin], { encoding: "utf8" });
      expect(cc.status, cc.stderr).toBe(0);

      // Simulate Tauri zeroing ELF bytes 8..10 (AppImage magic offset): ELF64 EI_PAD stays valid.
      const elf = readFileSync(bin);
      elf[8] = 0;
      elf[9] = 0;
      elf[10] = 0;
      writeFileSync(bin, elf);

      expect(spawnSync(bin, ["--plugin-api-version"], { encoding: "utf8" }).stdout.trim()).toBe("0");
      expect(spawnSync(bin, ["--plugin-type"], { encoding: "utf8" }).stdout.trim()).toBe("output");

      const appDir = join(dir, "SideKick.AppDir");
      const runtime = join(dir, "runtime-x86_64");
      const output = join(dir, "SideKick_test_amd64.AppImage");
      const runtimeBytes = Buffer.from("FAKE-TYPE2-RUNTIME-HEADER-64B".padEnd(64, "\0"));
      writeFileSync(runtime, runtimeBytes);

      spawnSync("mkdir", ["-p", appDir]);
      writeFileSync(join(appDir, "AppRun"), "#!/bin/sh\nexit 0\n");
      writeFileSync(join(appDir, "SideKick.png"), "png");

      const pack = spawnSync(bin, ["--appimage-extract-and-run", "--appdir", appDir], {
        encoding: "utf8",
        env: { ...process.env, LDAI_OUTPUT: output, SIDEKICK_APPIMAGE_RUNTIME: runtime },
      });
      expect(pack.status, pack.stderr).toBe(0);
      expect(readlinkSync(join(appDir, ".DirIcon"))).toBe("SideKick.png");

      const mode = statSync(output).mode & 0o777;
      expect(mode & 0o111).toBe(0o111);

      const image = readFileSync(output);
      expect(image.subarray(0, runtimeBytes.length).equals(runtimeBytes)).toBe(true);
      // SquashFS superblock immediately follows runtime: magic "hsqs", compression id 6 (zstd), level 6.
      const sq = image.subarray(runtimeBytes.length);
      expect(sq.subarray(0, 4).toString("ascii")).toBe("hsqs");
      expect(sq.readUInt16LE(20)).toBe(6);
      // Compression options flag (0x0400) is set when non-default zstd level (6) is passed.
      expect(sq.readUInt16LE(24) & 0x0400).toBe(0x0400);
      expect(sq.readInt32LE(96 + 2)).toBe(6);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
