# Build environment for the AppImage (scripts/linux.mjs).
# Ubuntu 24.04 LTS (Noble) ships glibc 2.39, GStreamer 1.24 (FFmpeg 6.1), and modern WebKitGTK 4.1 with GPU Skia:
# binaries linked here run on modern distributions (Ubuntu 24.04+, Debian 13, Fedora 40+, Arch/CachyOS, Mint 22, SteamOS 3.6+).
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y \
      build-essential mold squashfs-tools curl wget file xz-utils patchelf \
      libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev \
      gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav gstreamer1.0-gl libmpv2 \
 && rm -rf /var/lib/apt/lists/*

# Official static FUSE3 AppImage runtime + fast zstd level-6 output plugin (replaces appimagetool's slow zstd level 15).
RUN mkdir -p /usr/local/share/appimage /usr/local/lib/sidekick \
 && curl -fsSL https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64 \
      -o /usr/local/share/appimage/runtime-x86_64 \
 && chmod 644 /usr/local/share/appimage/runtime-x86_64
COPY pack-appimage.c /tmp/pack-appimage.c
RUN gcc -O2 -Wall -Wextra -Werror /tmp/pack-appimage.c \
      -o /usr/local/lib/sidekick/linuxdeploy-plugin-appimage.AppImage \
 && rm /tmp/pack-appimage.c

# The container runs as the host user (so build output is not owned by root): the toolchain must be readable by anyone,
# and its bin directory comes first on PATH so no rustup proxy has to write to a home directory.
ENV RUSTUP_HOME=/usr/local/rustup
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | CARGO_HOME=/usr/local/cargo sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path \
 && chmod -R a+rX /usr/local/rustup /usr/local/cargo
ENV PATH=/usr/local/rustup/toolchains/stable-x86_64-unknown-linux-gnu/bin:/usr/local/cargo/bin:$PATH

RUN curl -fsSL https://nodejs.org/dist/v24.22.2/node-v24.22.2-linux-x64.tar.xz \
      | tar -xJ -C /usr/local --strip-components=1

# Its own Tauri CLI: the host's node_modules may come from Windows (no Linux binding, pnpm junctions do not resolve here).
ARG TAURI_CLI_VERSION
RUN npm install -g "@tauri-apps/cli@${TAURI_CLI_VERSION}"
