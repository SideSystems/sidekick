//! Embeds the already built SideKick app (compressed) into the installer.
//! Build the app first (`pnpm tauri build` in the repo root), or point
//! `SIDEKICK_EXE` at another build of it.

use std::{env, fs, io::Write, path::PathBuf};

const MANIFEST: &str = r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security><requestedPrivileges>
      <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
    </requestedPrivileges></security>
  </trustInfo>
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
  </dependentAssembly></dependency>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
    <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
  </application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
    <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
  </windowsSettings></application>
</assembly>"#;

fn main() {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    println!("cargo:rerun-if-env-changed=SIDEKICK_EXE");
    println!("cargo:rerun-if-env-changed=SIDEKICK_CHANNEL");

    let exe = env::var_os("SIDEKICK_EXE")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("../../src-tauri/target/release/sidekick.exe"));
    println!("cargo:rerun-if-changed={}", exe.display());
    let bytes = fs::read(&exe).unwrap_or_else(|e| {
        panic!("SideKick app not found at {} ({e}). Run `pnpm tauri build` in the repo root first.", exe.display())
    });
    let mut enc = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::best());
    enc.write_all(&bytes).unwrap();
    fs::write(out.join("payload.bin"), enc.finish().unwrap()).unwrap();

    let conf_path = root.join("../../src-tauri/tauri.conf.json");
    println!("cargo:rerun-if-changed={}", conf_path.display());
    let conf: serde_json::Value = serde_json::from_str(&fs::read_to_string(conf_path).unwrap()).unwrap();
    // A nightly build shows its full version (`1.2.3-nightly.20270102.5`), so each night counts as an update.
    println!("cargo:rerun-if-env-changed=SIDEKICK_BUILD");
    let version = conf["version"].as_str().unwrap();
    match (env::var("SIDEKICK_CHANNEL").as_deref(), env::var("SIDEKICK_BUILD")) {
        (Ok("nightly"), Ok(build)) => println!("cargo:rustc-env=APP_VERSION={version}-nightly.{build}"),
        _ => println!("cargo:rustc-env=APP_VERSION={version}"),
    }

    let windows = tauri_build::WindowsAttributes::new().app_manifest(MANIFEST);
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).unwrap();
}
