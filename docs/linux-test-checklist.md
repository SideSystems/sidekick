# Linux parity checklist (WebKitGTK)

Walk this once. Columns: **AppImage** and **X11** (AppImage with `GDK_BACKEND=x11`).
`[x]` means verified by the implementer and how; `[ ]` means the maintainer still has to check it.
Sign in yourself (the implementer never enters credentials). With a real Kick account, test only things that are harmless
or easy to undo: no bans, no mod actions on other people's channels, no purchases.

Sign-in on Linux goes through the system browser: Kick's bot protection blocks its login form inside the app's built-in
browser (WebKitGTK), so the app gets no kick.com session. Following sync, follow/unfollow on Kick and the other kick.com-only
features (drops, collectibles, subscriptions, polls, predictions, muted users) show a "not available on Linux" note instead. That is
expected, not a failure.

## Launch commands

- AppImage (Plasma Wayland): `release/SideKick_<version>_amd64.AppImage`
- AppImage (X11): `GDK_BACKEND=x11 release/SideKick_<version>_amd64.AppImage`
- Logs: `~/.local/share/dev.kickdesktop.app/logs`
- Detailed log without the UI (black window): `SIDEKICK_DETAILED_LOG=1 release/SideKick_<version>_amd64.AppImage`
- Only one instance runs at a time (single-instance); close the other instance first.

## Automated, verified

- [x] `pnpm build` with `build.target: ["chrome120", "safari17"]` (build output)
- [x] `pnpm typecheck && pnpm test && cargo test --manifest-path src-tauri/Cargo.toml` (494 frontend tests, 93 Rust tests)
- [x] `pnpm release` (no `--publish`) produces the AppImage with the new target

## Manual (Needs maintainer)

| Item | AppImage | X11 |
| --- | --- | --- |
| App starts, window and tray icon appear, log has no errors | [ ] | [ ] |
| Taskbar/dock groups the window under the SideKick icon (Wayland app_id matches the desktop file) | [ ] | n/a |
| OAuth sign-in via system browser (loopback `localhost:51735`) | [ ] | [ ] |
| Every "Sign in" opens the system browser; no kick.com sign-in window ever opens | [ ] | [ ] |
| Settings → Account and the Rewards pages show the "not available on Linux" note, with no sign-in button for kick.com | [ ] | [ ] |
| Subscribe / gift opens kick.com in the browser | [ ] | [ ] |
| Live 1080p60 plays | [ ] | [ ] |
| Quality switch | [ ] | [ ] |
| DVR (seek back in a live stream) | [ ] | [ ] |
| VOD playback | [ ] | [ ] |
| Clips playback | [ ] | [ ] |
| Clip download | [ ] | [ ] |
| Audio enhancer | [ ] | [ ] |
| Fullscreen enter / leave, including from maximised | [ ] | [ ] |
| Big Picture | [ ] | [ ] |
| Chat: send a message | [ ] | [ ] |
| Chat: 7TV emotes render | [ ] | [ ] |
| Chat: mod commands | [ ] | [ ] |
| Chat pop-out | [ ] | [ ] |
| SideChat window | [ ] | [ ] |
| SideChat: desktop action "Open SideChat" | [ ] | [ ] |
| SideChat: "start with only SideChat" | [ ] | [ ] |
| SideChat: always-on-top (X11 only) | n/a | [ ] |
| Tray: Open SideKick | [ ] | [ ] |
| Tray: Open SideChat | [ ] | [ ] |
| Tray: Quit | [ ] | [ ] |
| Close button: ask / tray / quit each behave | [ ] | [ ] |
| Second launch focuses the first instance | [ ] | [ ] |
| Go-live notification while unfocused | [ ] | [ ] |
| Each notification sound choice plays | [ ] | [ ] |
| Diagnostics export reveals the file | [ ] | [ ] |
| Detailed logging: on and restarted, the log has `perf:` and `[stderr]` lines; off and restarted, it has neither | [ ] | [ ] |
| "Open log folder" opens the file manager (Dolphin) | [ ] | [ ] |
| Window size and position remembered after restart | [ ] | [ ] |
| Settings, Player: choices take effect after "Restart" (both GPUs listed) | [ ] | [ ] |
| Recording in mpv (Settings, Player: engine on Native; AppImage: mpv 0.37): a Kick recording plays, with no `<video>` in its player | [ ] | [ ] |
| Recording in mpv: volume and mute, with the audio enhancer on and off | [ ] | [ ] |
| Recording with the engine on WebKit: plays in a `<video>`; volume and mute follow the slider at every step, with the audio enhancer on and off | [ ] | [ ] |
| Recording in mpv: seek by click, drag, arrow keys and ±10 s; the chat follows | [ ] | [ ] |
| Recording in mpv: speed 0.5x to 2x | [ ] | [ ] |
| Recording in mpv: quality switch while playing and while paused | [ ] | [ ] |
| Recording in mpv: closed and opened again, it goes on at the saved second | [ ] | [ ] |
| Recording in mpv: fullscreen, theatre mode, picture fit / zoom / fill | [ ] | [ ] |
| Recording in mpv: the live mini player over it shows its own picture, and both keep playing | [ ] | [ ] |
| Recording in mpv: reloading the window stops all sound | [ ] | [ ] |
| Recording in mpv with `SIDEKICK_SUBSURFACE=0`: picture, controls and mini player as without it | [ ] | n/a |
| Clips in mpv: a Kick clip, a Twitch clip, reels and the clip editor play, with no `<video>` in the page | [ ] | [ ] |
| Clips in mpv: volume and mute in all four, with the audio enhancer on and off | [ ] | [ ] |
| Clip over a live stream: the clip is on top, the stream dimmed behind it, and it goes on when the clip closes | [ ] | [ ] |
| Clip in mpv: fullscreen; the end screen shows and "replay" starts it from 0 | [ ] | [ ] |
| Reels in mpv: fast scrolling shows no picture of a reel already left and never plays two sounds | [ ] | [ ] |
| Reels in mpv: 5 minutes of scrolling without steady memory growth | [ ] | [ ] |
| Clip editor in mpv: the selection loops, and dragging either end while it plays moves the loop at once | [ ] | [ ] |
| Clips in mpv: reloading the window stops all sound | [ ] | [ ] |
| Clips in mpv with `SIDEKICK_SUBSURFACE=0`: as without it | [ ] | n/a |
| Clips, reels and the clip editor with the engine on WebKit: play in a `<video>` | [ ] | [ ] |
| Multistream in mpv: four tiles, Kick and Twitch, play in every layout, with no `<video>` in the page | [ ] | n/a |
| Multistream in mpv: each tile's own volume, mute and quality, and the audio enhancer, change only that tile | [ ] | n/a |
| Multistream in mpv: dragging, resizing and swapping tiles, the strip and back: each picture stays in its tile | [ ] | n/a |
| Multistream in mpv: a playing stream dragged into a multistream goes on in its tile, with no gap in the sound | [ ] | n/a |
| Multistream in mpv: a ninth stream at once plays through WebKit instead | [ ] | n/a |
| Multistream in mpv: a channel that ends shows "is offline" on black, and plays again by itself when it is back | [ ] | n/a |
| Multistream with `SIDEKICK_SUBSURFACE=0`, and on X11: tiles and stream windows play in a `<video>` | [ ] | [ ] |
| Stream windows in mpv: two beside a playing main window; moved, resized, closed and opened again | [ ] | n/a |
| Stream windows in mpv: reloading the main window does not stop them | [ ] | n/a |
| Clip window in mpv: a clip from SideChat, then a second one in its place; it plays on while the main window is in the tray | [ ] | [ ] |
| Panels in mpv: a stream in a panel behind is heard and not seen; its picture is there at once when the panel is back | [ ] | n/a |
| Twitch in mpv: a live stream in the main player, the mini player, a multistream tile and a stream window, with no `<video>` in the page | [ ] | [ ] |
| Twitch in mpv: every quality, audio only, volume and mute, the audio enhancer | [ ] | [ ] |
| Twitch in mpv: when an ad starts, the "Ad" badge shows for a moment at most and the stream goes on without the ad | [ ] | [ ] |
| Twitch in mpv: a channel that ends shows "is offline" on black, and plays again by itself when it is back | [ ] | [ ] |
| Twitch recording in mpv: plays, seeks, changes quality, goes on through a muted part and at the saved second | [ ] | [ ] |
| Twitch with the engine on WebKit: a live stream and a recording play in a `<video>` | [ ] | [ ] |
| Song recognition in mpv: a song is found in a Kick stream, a Twitch stream, a recording and a clip | [ ] | [ ] |
| Song recognition in mpv: found with the player muted, and right after a seek | [ ] | [ ] |
| Song recognition in mpv: no gap in picture or sound when the button is pressed | [ ] | [ ] |
| Song recognition with the engine on WebKit: a song is found in a live stream | [ ] | [ ] |
