//! Release builds can ship with a Kick developer app baked in, so users only
//! sign in. The client ID (public) and the token proxy URL come from `KICK_CLIENT_ID` /
//! `KICK_AUTH_PROXY`, the proxy being the only place that knows the client secret.
//! `KICK_CLIENT_SECRET` still works for local builds without a proxy but must not be
//! used for releases: it ends up readable inside the executable.
//! Values come from the environment or an untracked `.env.local` next to this file.
//! Without them the app asks for a user's own credentials, as in a source build.

/// `TWITCH_CLIENT_ID`: the public Twitch app (device code flow, no secret).
/// `SIDEKICK_LOCAL_PARTNERS`: a debug build asks server/testing/dashboard-server.js about partners.
const BUILTIN_VARS: [&str; 5] =
    ["KICK_CLIENT_ID", "KICK_CLIENT_SECRET", "KICK_AUTH_PROXY", "TWITCH_CLIENT_ID", "SIDEKICK_LOCAL_PARTNERS"];

/// The release channel (src/channel.rs): `SIDEKICK_CHANNEL=nightly` and the nightly build id `SIDEKICK_BUILD`.
const CHANNEL_VARS: [&str; 2] = ["SIDEKICK_CHANNEL", "SIDEKICK_BUILD"];

fn main() {
    for name in BUILTIN_VARS.iter().chain(&CHANNEL_VARS) {
        println!("cargo:rerun-if-env-changed={name}");
    }
    println!("cargo:rerun-if-changed=.env.local");
    if let Ok(text) = std::fs::read_to_string(".env.local") {
        for line in text.lines() {
            let line = line.trim();
            let Some((key, value)) = line.split_once('=') else { continue };
            let (key, value) = (key.trim(), value.trim().trim_matches(['"', '\'']));
            // A variable set in the environment (CI) wins over the file.
            if BUILTIN_VARS.contains(&key) && !value.is_empty() && std::env::var_os(key).is_none() {
                println!("cargo:rustc-env={key}={value}");
            }
        }
    }
    tauri_build::build()
}
