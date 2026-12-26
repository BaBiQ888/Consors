use crate::windows_rules::markdown;
use std::{
    ffi::OsString,
    fs::{self, File},
    io::Write,
    os::windows::{ffi::OsStringExt, fs::MetadataExt},
    path::{Component, Path, PathBuf, Prefix},
};
use windows_sys::{core::w, Win32::UI::Controls::Dialogs::*};

const ERROR: &str = "无法保存。请选择可写的本地文件夹，检查文件占用和剩余空间。";

fn choose(name: &str) -> Result<Option<PathBuf>, &'static str> {
    let mut file = super::wide(name);
    file.resize(32768, 0);
    let mut dialog = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: super::tray::owner(),
        lpstrFilter: w!("Markdown (*.md)\0*.md\0"),
        lpstrDefExt: w!("md"),
        lpstrFile: file.as_mut_ptr(),
        nMaxFile: file.len() as u32,
        Flags: OFN_PATHMUSTEXIST
            | OFN_NOCHANGEDIR
            | OFN_OVERWRITEPROMPT
            | OFN_NOREADONLYRETURN
            | OFN_EXPLORER
            | OFN_DONTADDTORECENT,
        ..Default::default()
    };
    if unsafe { GetSaveFileNameW(&mut dialog) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err(ERROR)
        };
    }
    let len = file.iter().position(|&n| n == 0).ok_or(ERROR)?;
    Ok(Some(OsString::from_wide(&file[..len]).into()))
}

fn local_file(path: &Path) -> bool {
    let disk = matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)));
    if !disk
        || !path.is_absolute()
        || !path
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(markdown)
    {
        return false;
    }
    for entry in path.ancestors() {
        match fs::symlink_metadata(entry) {
            Ok(info)
                if info.file_attributes() & 0x400 == 0
                    && if entry == path {
                        info.is_file()
                    } else {
                        info.is_dir()
                    } => {}
            Err(e) if entry == path && e.kind() == std::io::ErrorKind::NotFound => {}
            _ => return false,
        }
    }
    true
}

pub fn save(name: String, body: String, probe: Option<&Path>) -> Result<bool, &'static str> {
    let path = if let Some(dir) = probe {
        dir.join("交付 样本.md")
    } else if let Some(path) = choose(if markdown(&name) {
        &name
    } else {
        "工作稿.md"
    })? {
        path
    } else {
        return Ok(false);
    };
    if !local_file(&path) {
        return Err("请选择本地普通文件夹，使用有效的 .md 文件名。");
    }
    let tmp = path.with_file_name(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let mut file = File::create_new(&tmp).map_err(|_| ERROR)?;
    let result = file
        .write_all(body.as_bytes())
        .and_then(|_| file.sync_all());
    drop(file);
    if result.and_then(|_| fs::rename(&tmp, &path)).is_err() {
        let _ = fs::remove_file(tmp);
        return Err(ERROR);
    }
    if probe.is_some() && fs::read(&path).as_deref().ok() != Some(body.as_bytes()) {
        return Err("保存回读失败。");
    }
    Ok(true)
}
