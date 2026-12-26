fn mac_adapter() {
    use std::{env, path::PathBuf, process::Command};
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        _ => panic!("不支持的 Mac 架构"),
    };
    let object = out.join("Mac.o");
    let cache = out.join("Modules");
    // Like the Swift-only builder, shadow just the duplicate module map
    // left by some Command Line Tools upgrades. Never modify the SDK.
    let compiler = Command::new("xcrun")
        .args(["--find", "swiftc"])
        .output()
        .unwrap();
    let swift = PathBuf::from(String::from_utf8(compiler.stdout).unwrap().trim());
    let headers = swift.parent().unwrap().join("../include/swift");
    let headers = headers.canonicalize().unwrap_or(headers);
    let read = |file| {
        std::fs::read_to_string(headers.join(file))
            .unwrap_or_default()
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_owned()
    };
    let old = read("module.modulemap");
    let mut args = Command::new("xcrun");
    args.arg("swiftc");
    if old.contains("module SwiftBridging") && old == read("bridging.modulemap") {
        let empty = out.join("empty");
        let overlay = out.join("overlay.json");
        std::fs::write(&empty, "").unwrap();
        std::fs::write(&overlay, format!(
            r#"{{"version":0,"roots":[{{"type":"file","name":{:?},"external-contents":{:?}}}]}}"#,
            headers.join("module.modulemap"), empty)).unwrap();
        args.arg("-vfsoverlay")
            .arg(&overlay)
            .args(["-Xcc", "-ivfsoverlay", "-Xcc"])
            .arg(overlay);
    }
    let compiled = args
        .arg("-file-prefix-map")
        .arg(format!("{}=/source", env::current_dir().unwrap().display()))
        .args(["-parse-as-library", "-O", "-target"])
        .arg(format!("{arch}-apple-macosx13.0"))
        .arg("-module-cache-path")
        .arg(cache)
        .args(["-emit-object", "src/Mac.swift", "-o"])
        .arg(&object)
        .status()
        .unwrap();
    assert!(compiled.success());
    let sdk = Command::new("xcrun")
        .arg("--show-sdk-path")
        .output()
        .unwrap();
    assert!(sdk.status.success());
    println!(
        "cargo:rustc-link-search=native={}/usr/lib/swift",
        String::from_utf8(sdk.stdout).unwrap().trim()
    );
    println!("cargo:rustc-link-arg={}", object.display());
    println!("cargo:rerun-if-changed=src/Mac.swift");
}

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "office",
        "desktop_window",
        "desktop_alerts",
        "desktop_update",
        "save_markdown",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest)).unwrap();
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap() == "macos" {
        mac_adapter();
    }
    println!("cargo:rerun-if-changed=ui");
}
