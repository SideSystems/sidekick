//! Which app this build is: SideKick, or SideKick Nightly when built with `SIDEKICK_CHANNEL=nightly`
//! (scripts/release.mjs --nightly). Nightly has its own identifier (tauri.nightly.conf.json), so its data and
//! single-instance lock are separate; the keyring service and the update channel follow from here.

/// True in SideKick Nightly builds.
pub fn nightly() -> bool {
    option_env!("SIDEKICK_CHANNEL") == Some("nightly")
}

/// The nightly build id `YYYYMMDD.<run>`, set by the nightly workflow. None in stable builds.
pub const BUILD: Option<&str> = option_env!("SIDEKICK_BUILD");

/// The keyring service the app's secrets live under. Nightly's differs, so it never reads or replaces stable sign-ins.
pub fn keyring_service(nightly: bool) -> &'static str {
    if nightly {
        "systems.side.sidekick.nightly"
    } else {
        "dev.kickdesktop.app"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_keeps_its_keyring_service() {
        assert_eq!(keyring_service(false), "dev.kickdesktop.app");
    }

    #[test]
    fn nightly_has_its_own_keyring_service() {
        assert_eq!(keyring_service(true), "systems.side.sidekick.nightly");
    }
}
