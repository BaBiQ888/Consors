use crate::{system, trusted, Desktop, Request};
use serde_json::{json, Value};
use std::{path::Path, process::Command, sync::atomic::Ordering};
use tauri::{Manager, State, WebviewWindow};

fn valid_binding(binding: &Value) -> bool {
    binding.as_object().is_some_and(|map| map.len() == 3)
        && [("id", 32), ("client", 48), ("revision", 32)]
            .iter()
            .all(|(key, size)| {
                binding[*key]
                    .as_str()
                    .is_some_and(|s| s.len() == *size && s.bytes().all(|b| b.is_ascii_hexdigit()))
            })
}

#[tauri::command]
pub async fn desktop_update(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    action: String,
    binding: Option<Value>,
) -> Result<Value, &'static str> {
    trusted(&window)?;
    if state.probe || option_env!("CONSORS_DESKTOP_UPDATES").is_none() {
        return if action == "status" {
            Ok(json!({"phase":"unavailable","automatic":false,
                "build":option_env!("CONSORS_DESKTOP_BUILD").and_then(|n| n.parse::<u16>().ok())}))
        } else {
            Err("此构建未启用更新。")
        };
    }
    let install = action == "install";
    if install {
        if !binding.as_ref().is_some_and(valid_binding) {
            return Err("工作区已变化。");
        }
        if !system::main_thread(&window, crate::native::upgrade).await? {
            return Ok(json!({"cancelled":true}));
        }
    } else if binding.is_some()
        || !matches!(
            action.as_str(),
            "status" | "check" | "enable" | "disable" | "cancel"
        )
    {
        return Err("未知更新操作。");
    }
    let (receipt, root) = {
        let mut host = state.host.lock().map_err(|_| "服务不可用。")?;
        (
            host.submit(Request::update(&action, binding))?,
            host.data.clone(),
        )
    };
    let result = receipt.wait().await?;
    if !install || result["error"].is_string() {
        return Ok(result);
    }
    let staged = result["handoff"].as_str().map(Path::new);
    if !staged.is_some_and(|path| handoff(&root, path, &result).is_some()) {
        return Ok(
            json!({"active":false,"error":"未能启动安装，请重新打开当前版本，检查安装目录权限。"}),
        );
    }
    state.updating.store(true, Ordering::Release);
    system::route(window.app_handle(), "exit");
    Ok(json!({"phase":"installing"}))
}

#[cfg(windows)]
fn handoff(root: &Path, path: &Path, result: &Value) -> Option<()> {
    use sha2::{Digest, Sha256};
    use std::{fs::File, os::windows::fs::OpenOptionsExt};
    if path != root.join("desktop-updates").join("Setup.exe") || path.is_symlink() {
        return None;
    }
    // Deny writes and deletes between the last digest check and CreateProcess.
    let mut file = File::options().read(true).share_mode(1).open(path).ok()?;
    if file.metadata().ok()?.len() > 256 * 1024 * 1024 {
        return None;
    }
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash).ok()?;
    if format!("{:x}", hash.finalize()) != result["sha256"].as_str()? {
        return None;
    }
    Command::new(path)
        .args(["/S", "/CONSORSUPDATE"])
        .spawn()
        .ok()?;
    Some(())
}

#[cfg(target_os = "macos")]
static RELAUNCH: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

#[cfg(target_os = "macos")]
fn exchange(current: &Path, staged: &Path) -> Option<()> {
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let stage = staged.parent()?;
    if staged.file_name()? != "Consors Desktop.app"
        || current.extension()? != "app"
        || stage.parent()? != current.parent()?
        || !stage
            .file_name()?
            .to_str()?
            .starts_with(".consors-upgrade-")
        || [stage, current, staged]
            .iter()
            .any(|p| p.is_symlink() || !p.is_dir())
    {
        return None;
    }
    let a = CString::new(current.as_os_str().as_bytes()).ok()?;
    let b = CString::new(staged.as_os_str().as_bytes()).ok()?;
    // One filesystem operation. The previous bundle remains intact in stage.
    (unsafe { libc::renamex_np(a.as_ptr(), b.as_ptr(), libc::RENAME_SWAP) } == 0).then_some(())
}

#[cfg(target_os = "macos")]
fn handoff(_: &Path, path: &Path, _: &Value) -> Option<()> {
    let exe = std::env::current_exe().ok()?;
    let current = exe.ancestors().nth(3)?;
    exchange(current, path)?;
    let _ = RELAUNCH.set(current.to_owned());
    Some(())
}

#[cfg(target_os = "macos")]
pub fn relaunch() {
    if let Some(path) = RELAUNCH.get() {
        let _ = Command::new("/usr/bin/open").arg("-n").arg(path).spawn();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn revision_only() {
        let mut binding =
            json!({"id":"a".repeat(32),"revision":"f".repeat(32),"client":"0".repeat(48)});
        assert!(valid_binding(&binding));
        binding["path"] = json!("other");
        assert!(!valid_binding(&binding));
        assert!(Request::update("install", None).internal());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn exchange_retains_previous_and_rejects_wrong_directory() {
        use std::fs;
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let current = dir.join("Current.app");
        let staged = dir.join(".consors-upgrade-test/Consors Desktop.app");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(&staged).unwrap();
        fs::write(current.join("version"), "old").unwrap();
        assert!(exchange(&current, &current).is_none());
        assert!(exchange(&current, &staged).is_some());
        assert!(!current.join("version").exists());
        assert_eq!(fs::read_to_string(staged.join("version")).unwrap(), "old");
        fs::remove_dir_all(dir).unwrap();
    }
}
