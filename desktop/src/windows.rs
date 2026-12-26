mod delivery;
mod tray;

pub use delivery::save;
use std::{
    io,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::Child,
    ptr::{null, null_mut},
};
pub use tray::{confirm, install, probe, remove, settings, update};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
        System::{JobObjects::*, Threading::CreateMutexW},
        UI::WindowsAndMessaging::*,
    },
};

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

fn report(probe: bool, message: &str) {
    if probe {
        eprintln!("{message}");
    } else {
        unsafe {
            MessageBoxW(
                null_mut(),
                wide(message).as_ptr(),
                w!("Consors Desktop"),
                MB_OK | MB_ICONERROR,
            );
        }
    }
}

pub fn upgrade() -> bool {
    unsafe {
        MessageBoxW(tray::owner(), w!("请先保存草稿。升级将备份工作区并重新打开 Consors。有工作运行、定时计划或备份失败时会保留当前版本。继续吗？"),
          w!("备份并重启 Consors"), MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) == IDYES
    }
}

pub fn startup_error(probe: bool) {
    report(
        probe,
        "无法启动办公室。请确认系统托盘、存储权限和 WebView2 运行时可用，再重新打开。",
    );
}

fn reopen_message() -> u32 {
    unsafe { RegisterWindowMessageW(w!("Consors.Office.Desktop.Show")) }
}

pub fn reopen(probe: bool) {
    let msg = reopen_message();
    if !probe && msg != 0 {
        unsafe {
            PostMessageW(HWND_BROADCAST, msg, 0, 0);
        }
    }
}

pub fn preflight(probe: bool) -> Option<OwnedHandle> {
    if !tauri::webview_version().is_ok_and(|version| !version.is_empty() && version != "0.0.0.0") {
        report(probe, "请从 Microsoft 官网安装或修复 Edge WebView2 Evergreen 运行时，再打开办公室。\nhttps://developer.microsoft.com/microsoft-edge/webview2/");
        std::process::exit(1);
    }
    if probe {
        return None;
    }
    // The installer takes the same per-session lock while replacing binaries.
    unsafe {
        let handle = CreateMutexW(null(), 0, w!("Local\\Consors.Office.Desktop"));
        if handle.is_null() {
            startup_error(false);
            std::process::exit(1);
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            reopen(false);
            std::process::exit(0);
        }
        Some(OwnedHandle::from_raw_handle(handle))
    }
}

// Attach before sending the initial workspace handshake. Dropping the final
// handle also cleans up descendants if the host crashes or is terminated.
pub fn contain(child: &Child) -> io::Result<OwnedHandle> {
    unsafe {
        let raw = CreateJobObjectW(null(), null());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(raw, child.as_raw_handle()) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }
}
