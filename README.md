<p align="center">
  <img src="assets/logo.svg" width="112" alt="SideKick logo">
</p>

<h1 align="center">SideKick</h1>

<p align="center">A desktop client for Kick and Twitch, for Windows and Linux.</p>

<p align="center">
  <a href="https://github.com/SideSystems/sidekick/releases/latest">Download</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<!-- Screenshots: docs/screenshots/*.png -->

## Features

- Its own video player, up to 1080p60, with low-latency live playback and rewind into the running broadcast.
- Live chat with 7TV, BTTV and FFZ emotes, mentions, highlights, moderation tools and a separate chat window (SideChat).
- Follows synced with your Kick account, go-live notifications, a tray icon and taskbar shortcuts.
- Several streams at once, picture-in-picture, clips and past broadcasts.
- Kick and Twitch side by side.
- A keyboard-driven Big Picture mode, themes, Czech and English.
- Its own installer and signed automatic updates.

## Download

Get the latest version from [Releases](https://github.com/SideSystems/sidekick/releases/latest):

- **Windows 10/11:** `SideKick_<version>_Setup.exe`. Installs for the current user, no admin rights needed.
- **Linux (x86_64):** `SideKick_<version>_amd64.AppImage`. Needs glibc 2.39 or newer (Ubuntu 24.04+, Debian 13, Fedora 40+, Arch) and a
  Secret Service (GNOME Keyring, KWallet or KeePassXC) for sign-in. Run `chmod +x SideKick_*_amd64.AppImage` and start it.

Both update themselves from inside the app (Settings → Updates). Every download is checked against the signing key built into the app
before it runs.

## Privacy

- Watching and reading chat work without signing in.
- Sign-in tokens are kept in the system credential store (Windows Credential Manager, Secret Service on Linux), never in plain files.
- The release builds send Kick token requests through a small token proxy ([server/](server/README.md)) that adds the app's client
  secret. It sees the token request and nothing else, and it logs nothing.
- **Anonymous usage count:** a random id and the app version, every few hours, so we know how many people use SideKick. No account,
  name or IP address is stored. Turn it off in Settings → Updates.
- Everything else goes straight from your computer to Kick, Twitch and the services you turn on (7TV, Spotify, …).

## Building from source

Requirements: Node 24, pnpm 10+, Rust stable. On Windows the MSVC toolchain; WebView2 is already part of Windows 11. On Linux
`webkit2gtk-4.1`, `libayatana-appindicator` (GTK3), `librsvg`, `openssl` and GStreamer with the good, bad and libav plugins.

```sh
git clone https://github.com/SideSystems/sidekick.git
cd sidekick
pnpm install
pnpm tauri dev
```

The first Rust build takes a few minutes. After that the frontend reloads on save and Rust changes restart the app.

### Your own Kick developer app

A build from source has no Kick app built in, so on first launch SideKick asks you to connect one of your own:

1. Open <https://kick.com/settings/developer> (2FA must be on) and create an app.
2. Set its redirect URL to `http://localhost:51735/callback`.
3. Enable the scopes `user:read`, `channel:read`, `chat:write` and `moderation:ban`.
4. Paste the client ID and secret into SideKick. They are checked with Kick and kept in the system credential store.

To build your app into the executable instead, copy `src-tauri/env.local.example` to `src-tauri/.env.local` and fill it in:

| Variable             | What it is                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `KICK_CLIENT_ID`     | Client ID of the Kick developer app. Public; it ends up in the executable.                                |
| `KICK_AUTH_PROXY`    | URL of your token proxy (see [server/](server/README.md)), which holds the client secret.                 |
| `KICK_CLIENT_SECRET` | Only for local builds without a proxy. It is readable inside the executable, so never share such a build. |
| `TWITCH_CLIENT_ID`   | A public Twitch app for Twitch sign-in (device code flow, no secret).                                     |

Environment variables win over `.env.local`. Changing them needs a rebuild.

### Checks

```sh
pnpm format:check                                # prettier
pnpm typecheck
pnpm test                                        # frontend (vitest)
cargo test --manifest-path src-tauri/Cargo.toml  # Rust
cd server && npm test                            # token proxy
```

## How the client secret stays out of the app

Kick requires the client secret for token requests even with PKCE, and anything inside an executable can be read out of it. Release
builds therefore contain only the client ID. Token requests (sign-in, refresh, app token) go to the token proxy in [server/](server/README.md),
which adds the secret and forwards them to Kick. The release script builds with an empty secret and refuses to continue if the secret
turns up in the binary.

## Releases

Releases are built by GitHub Actions when a maintainer pushes a tag `vX.Y.Z`: the Windows installer, the Linux AppImage, their update
signatures and `latest.json` are published together as one GitHub release. The version in `package.json`, `src-tauri/Cargo.toml` and
`src-tauri/tauri.conf.json` must match the tag, and the notes come from `release-notes/<version>.md`; the workflow stops before
building when they do not. Each file is signed with the release key, and `latest.json` is checked against the key compiled into the
updater before anything is published.

To release: bump the three versions, add `release-notes/X.Y.Z.md`, merge to `main`, then push the tag `vX.Y.Z`. A manual run of the
Release workflow (Actions tab) is a dry run: it builds both platforms and keeps the files as workflow artifacts without publishing.

Nightly builds are published as a separate app, SideKick Nightly, that installs next to the stable one.

## Project layout

| Path                   | What lives there                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/`                 | The React frontend: `features/` (screens and their state), `kick/` and `platforms/` (Kick and Twitch adapters), `i18n/` |
| `src/kick/unofficial/` | Integrations with undocumented Kick endpoints                                                                           |
| `src-tauri/`           | The Rust side: sign-in, secrets, HTTP to Kick and Twitch, the native Linux player, updates                              |
| `installer/`           | The Windows installer and uninstaller (a small Tauri app)                                                               |
| `server/`              | The token proxy and the SideKick Partners and badges API (Vercel functions)                                             |
| `scripts/`             | Release build, signing and the Linux AppImage build                                                                     |
| `release-notes/`       | Notes for each version, shown in the app after an update                                                                |

Logs: Settings → Advanced → Logs & diagnostics copies a report or opens the log folder. Tokens and secrets are masked before anything
is written.

## License

Copyright © 2026 Side Systems and contributors.

SideKick is free software under the [GNU General Public License v3.0 or later](LICENSE). Third-party artwork used by the themes and
chat effects is not covered by that license; see [ASSETS.md](ASSETS.md). Third-party code is listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Disclaimer

SideKick is not affiliated with, endorsed by or sponsored by Kick, Twitch or Spotify. It uses undocumented APIs that can change or
break at any time.
