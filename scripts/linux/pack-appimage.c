/*
 * Fast linuxdeploy output plugin (`linuxdeploy-plugin-appimage.AppImage`) for SideKick Linux builds.
 *
 * Replaces appimagetool's slow default zstd level-15 compression (~30-60 s on 480 MB AppDir) with
 * multithreaded `mksquashfs -comp zstd -Xcompression-level 6` (~3-5 s, ~5% larger) prepended with
 * the official static FUSE3 `AppImage/type2-runtime`. Compiled to a plain ELF64 binary so Tauri's
 * AppImage magic-byte patch (`dd seek=8 count=3`) only touches ELF64 `EI_PAD` zero bytes.
 */

#define _POSIX_C_SOURCE 200809L

#include <dirent.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

#define DEFAULT_RUNTIME "/usr/local/share/appimage/runtime-x86_64"
#define DEFAULT_ZSTD_LEVEL "6"
#define COPY_BUF_SIZE (1024 * 1024)

static const char *non_empty_env(const char *name) {
  const char *val = getenv(name);
  return (val && val[0] != '\0') ? val : NULL;
}

static int valid_zstd_level(const char *level) {
  char *end = NULL;
  long n = strtol(level, &end, 10);
  return level[0] != '\0' && end != NULL && *end == '\0' && n >= 1 && n <= 22;
}

static void ensure_dir_icon(const char *appdir) {
  char icon_link[PATH_MAX];
  if (snprintf(icon_link, sizeof(icon_link), "%s/.DirIcon", appdir) >= (int)sizeof(icon_link)) return;
  struct stat st;
  if (lstat(icon_link, &st) == 0) return;

  DIR *dir = opendir(appdir);
  if (!dir) return;
  struct dirent *entry;
  while ((entry = readdir(dir)) != NULL) {
    size_t len = strlen(entry->d_name);
    if (len > 4 && strcmp(entry->d_name + len - 4, ".png") == 0) {
      if (symlink(entry->d_name, icon_link) != 0) {
        fprintf(stderr, "pack-appimage: warning: could not symlink .DirIcon -> %s: %s\n", entry->d_name, strerror(errno));
      }
      break;
    }
  }
  closedir(dir);
}

static int run_mksquashfs(const char *appdir, const char *sqfs_path, const char *level) {
  pid_t pid = fork();
  if (pid < 0) {
    perror("pack-appimage: fork");
    return -1;
  }
  if (pid == 0) {
    char *const argv[] = {
        "mksquashfs",
        (char *)appdir,
        (char *)sqfs_path,
        "-root-owned",
        "-noappend",
        "-comp",
        "zstd",
        "-Xcompression-level",
        (char *)level,
        "-b",
        "131072",
        NULL,
    };
    execvp("mksquashfs", argv);
    perror("pack-appimage: execvp mksquashfs");
    _exit(127);
  }
  int status = 0;
  while (waitpid(pid, &status, 0) < 0) {
    if (errno != EINTR) {
      perror("pack-appimage: waitpid");
      return -1;
    }
  }
  if (!WIFEXITED(status) || WEXITSTATUS(status) != 0) {
    fprintf(stderr, "pack-appimage: mksquashfs failed (status %d)\n", status);
    return -1;
  }
  return 0;
}

static int append_file(FILE *dst, const char *src_path, unsigned char *buf) {
  FILE *src = fopen(src_path, "rb");
  if (!src) {
    fprintf(stderr, "pack-appimage: open %s: %s\n", src_path, strerror(errno));
    return -1;
  }
  size_t n;
  while ((n = fread(buf, 1, COPY_BUF_SIZE, src)) > 0) {
    if (fwrite(buf, 1, n, dst) != n) {
      fprintf(stderr, "pack-appimage: write failed: %s\n", strerror(errno));
      fclose(src);
      return -1;
    }
  }
  int err = ferror(src);
  fclose(src);
  if (err) {
    fprintf(stderr, "pack-appimage: read %s failed\n", src_path);
    return -1;
  }
  return 0;
}

int main(int argc, char **argv) {
  const char *appdir = NULL;
  for (int i = 1; i < argc; i++) {
    if (strcmp(argv[i], "--plugin-api-version") == 0) {
      puts("0");
      return 0;
    }
    if (strcmp(argv[i], "--plugin-type") == 0) {
      puts("output");
      return 0;
    }
    if (strcmp(argv[i], "--appdir") == 0 && i + 1 < argc) {
      appdir = argv[++i];
    } else if (strncmp(argv[i], "--appdir=", 9) == 0) {
      appdir = argv[i] + 9;
    }
  }

  if (!appdir || appdir[0] == '\0') {
    fprintf(stderr, "pack-appimage: missing --appdir\n");
    return 1;
  }

  char fallback_output[PATH_MAX];
  const char *output = non_empty_env("LDAI_OUTPUT");
  if (!output) output = non_empty_env("OUTPUT");
  if (!output) {
    if (snprintf(fallback_output, sizeof(fallback_output), "%s.AppImage", appdir) >= (int)sizeof(fallback_output)) {
      fprintf(stderr, "pack-appimage: output path too long\n");
      return 1;
    }
    output = fallback_output;
  }

  const char *runtime = non_empty_env("SIDEKICK_APPIMAGE_RUNTIME");
  if (!runtime) runtime = DEFAULT_RUNTIME;

  const char *level = non_empty_env("SIDEKICK_ZSTD_LEVEL");
  if (!level) level = DEFAULT_ZSTD_LEVEL;
  if (!valid_zstd_level(level)) {
    fprintf(stderr, "pack-appimage: invalid SIDEKICK_ZSTD_LEVEL '%s' (expected 1..22)\n", level);
    return 1;
  }

  ensure_dir_icon(appdir);

  char sqfs_path[PATH_MAX];
  char tmp_out[PATH_MAX];
  if (snprintf(sqfs_path, sizeof(sqfs_path), "%s.sqfs.tmp", output) >= (int)sizeof(sqfs_path) ||
      snprintf(tmp_out, sizeof(tmp_out), "%s.tmp", output) >= (int)sizeof(tmp_out)) {
    fprintf(stderr, "pack-appimage: temporary path too long\n");
    return 1;
  }

  unlink(sqfs_path);
  unlink(tmp_out);

  if (run_mksquashfs(appdir, sqfs_path, level) != 0) {
    unlink(sqfs_path);
    return 1;
  }

  unsigned char *buf = malloc(COPY_BUF_SIZE);
  if (!buf) {
    unlink(sqfs_path);
    fprintf(stderr, "pack-appimage: out of memory\n");
    return 1;
  }

  FILE *out = fopen(tmp_out, "wb");
  if (!out) {
    fprintf(stderr, "pack-appimage: open %s: %s\n", tmp_out, strerror(errno));
    free(buf);
    unlink(sqfs_path);
    return 1;
  }

  int rc = (append_file(out, runtime, buf) != 0 || append_file(out, sqfs_path, buf) != 0) ? 1 : 0;
  if (fclose(out) != 0) rc = 1;
  free(buf);
  unlink(sqfs_path);

  if (rc != 0) {
    unlink(tmp_out);
    return 1;
  }

  if (chmod(tmp_out, 0755) != 0 || rename(tmp_out, output) != 0) {
    fprintf(stderr, "pack-appimage: finalize %s: %s\n", output, strerror(errno));
    unlink(tmp_out);
    return 1;
  }
  return 0;
}
