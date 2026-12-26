use super::{reopen_message, wide};
use crate::{system::route, windows_rules::Notices, Desktop};
use std::{
    cell::RefCell,
    fs, io,
    path::PathBuf,
    ptr::{null, null_mut},
    sync::OnceLock,
};
use tauri::{App, AppHandle, Manager};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{Shell::*, WindowsAndMessaging::*},
    },
};

const CALLBACK: u32 = WM_APP + 114;
const KEY_SELECT: u32 = NIN_SELECT | 1;
static APP: OnceLock<AppHandle> = OnceLock::new();

#[derive(Default)]
struct Tray {
    owner: HWND,
    restart: u32,
    reopen: u32,
    ready: bool,
    status: String,
    pending: bool,
    testing: bool,
    sample: bool,
    prompting: bool,
    explained: bool,
    preference: PathBuf,
    enabled: bool,
    notices: Notices,
}

// Only the UI thread accesses HWND and the tray. Never hold a RefCell
// borrow across a Windows call that can pump messages.
thread_local! { static TRAY: RefCell<Tray> = RefCell::new(Tray::default()); }

pub fn owner() -> HWND {
    TRAY.with_borrow(|t| t.owner)
}

fn send(action: &str) {
    if let Some(app) = APP.get() {
        route(app, action);
    }
}

fn copy(field: &mut [u16], text: &str) {
    for (dest, unit) in field.iter_mut().zip(text.encode_utf16()) {
        *dest = unit;
    }
}

fn icon() -> NOTIFYICONDATAW {
    let mut data = NOTIFYICONDATAW {
        cbSize: size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: owner(),
        uID: 1,
        uFlags: NIF_TIP | NIF_SHOWTIP,
        ..Default::default()
    };
    TRAY.with_borrow(|t| copy(&mut data.szTip, &format!("Consors · {}", t.status)));
    data
}

fn add() -> bool {
    let mut data = icon();
    data.uCallbackMessage = CALLBACK;
    data.uFlags |= NIF_ICON | NIF_MESSAGE;
    let ok = unsafe {
        data.hIcon = LoadIconW(GetModuleHandleW(null()), 32512usize as _);
        if data.hIcon.is_null() || Shell_NotifyIconW(NIM_ADD, &data) == 0 {
            false
        } else {
            data.Anonymous.uVersion = NOTIFYICON_VERSION_4;
            if Shell_NotifyIconW(NIM_SETVERSION, &data) == 0 {
                Shell_NotifyIconW(NIM_DELETE, &data);
                false
            } else {
                true
            }
        }
    };
    TRAY.with_borrow_mut(|t| t.ready = ok);
    ok
}

pub fn remove() {
    if TRAY.with_borrow_mut(|t| std::mem::take(&mut t.ready)) {
        unsafe {
            Shell_NotifyIconW(NIM_DELETE, &icon());
        }
    }
}

fn notify() {
    if !TRAY.with_borrow_mut(|t| t.ready && t.enabled && t.notices.begin()) {
        return;
    }
    let mut data = icon();
    data.uFlags = NIF_INFO;
    data.dwInfoFlags = NIIF_INFO | NIIF_RESPECT_QUIET_TIME;
    copy(&mut data.szInfoTitle, "Consors · 新待办");
    copy(&mut data.szInfo, "有新的工作需要你查看。点击返回原单。");
    if unsafe { Shell_NotifyIconW(NIM_MODIFY, &data) } == 0 {
        TRAY.with_borrow_mut(|t| t.notices.finish());
    }
}

pub fn update(count: i32, running: i32, token: &str) {
    TRAY.with_borrow_mut(|t| {
        t.status = if count < 0 {
            "请重新连接工作台".into()
        } else {
            format!("待办 {count} · 运行中 {running}")
        };
        t.pending = count > 0;
        t.sample = count == 1 && !token.is_empty();
        t.notices.observe(token, t.enabled);
    });
    if unsafe { Shell_NotifyIconW(NIM_MODIFY, &icon()) } == 0 && !add() {
        send("show");
        return;
    }
    notify();
}

pub fn probe() -> bool {
    let ok = TRAY.with_borrow(|t| t.testing && t.ready && t.sample);
    if ok {
        send("latest");
    }
    ok
}

pub fn settings(change: bool) -> &'static str {
    let state = TRAY.with_borrow_mut(|t| {
        if change && !t.testing {
            let result = if t.enabled {
                fs::remove_file(&t.preference)
            } else {
                fs::File::create_new(&t.preference).map(drop)
            };
            if result.is_err() {
                return "error";
            }
            t.enabled = !t.enabled;
            if !t.enabled {
                t.notices.mute();
            }
        }
        if t.enabled {
            "on"
        } else {
            "off"
        }
    });
    if change && state == "off" {
        let mut data = icon();
        data.uFlags = NIF_INFO;
        unsafe {
            Shell_NotifyIconW(NIM_MODIFY, &data);
        }
    }
    state
}

pub fn confirm(exit: bool) {
    let (ready, testing, explained, busy) =
        TRAY.with_borrow(|t| (t.ready, t.testing, t.explained, t.prompting));
    if busy {
        return;
    }
    let action = if exit || !ready { "exit" } else { "hide" };
    if testing || (action == "hide" && explained) {
        return send(action);
    }
    let prompt = if action == "hide" {
        "收起到系统托盘？\n电脑保持唤醒时，已接单的工作可能继续计费。点击任务栏通知区域的楼宇图标可返回，右键可完全退出。"
    } else {
        "完全退出 Consors？\n本机服务和后台工作将停止。请先保存草稿，重新打开后核对原单和费用。"
    };
    TRAY.with_borrow_mut(|t| t.prompting = true);
    let yes = unsafe {
        MessageBoxW(
            owner(),
            wide(prompt).as_ptr(),
            w!("Consors Desktop"),
            MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2,
        ) == IDYES
    };
    TRAY.with_borrow_mut(|t| {
        t.prompting = false;
        if yes && action == "hide" {
            t.explained = true;
        }
    });
    if yes {
        send(action);
    }
}

fn menu() {
    let (status, pending, enabled) = TRAY.with_borrow(|t| (t.status.clone(), t.pending, t.enabled));
    let hwnd = owner();
    let id = unsafe {
        let popup = CreatePopupMenu();
        if popup.is_null() {
            return;
        }
        AppendMenuW(popup, MF_GRAYED, 0, wide(&status).as_ptr());
        AppendMenuW(popup, MF_STRING, 1, w!("打开办公室"));
        AppendMenuW(
            popup,
            if pending { MF_STRING } else { MF_GRAYED },
            2,
            w!("查看最新待办"),
        );
        AppendMenuW(popup, MF_SEPARATOR, 0, null());
        AppendMenuW(
            popup,
            if enabled { MF_CHECKED } else { MF_STRING },
            3,
            w!("系统通知"),
        );
        AppendMenuW(popup, MF_STRING, 4, w!("桌面设置…"));
        AppendMenuW(popup, MF_SEPARATOR, 0, null());
        AppendMenuW(popup, MF_STRING, 5, w!("完全退出…"));
        let mut point = POINT::default();
        GetCursorPos(&mut point);
        SetForegroundWindow(hwnd);
        let selected = TrackPopupMenu(
            popup,
            TPM_RETURNCMD | TPM_RIGHTBUTTON,
            point.x,
            point.y,
            0,
            hwnd,
            null(),
        );
        DestroyMenu(popup);
        PostMessageW(hwnd, WM_NULL, 0, 0);
        selected
    };
    match id {
        1 => send("show"),
        2 => send("latest"),
        3 => {
            if settings(true) == "error" {
                unsafe {
                    MessageBoxW(
                        null_mut(),
                        w!("无法保存通知设置，请检查存储权限。"),
                        w!("Consors Desktop"),
                        MB_ICONERROR,
                    );
                }
            }
            send("preferences");
        }
        4 => send("settings"),
        5 => confirm(true),
        _ => {}
    }
}

unsafe extern "system" fn callback(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    let (restart, reopen) = TRAY.with_borrow(|t| (t.restart, t.reopen));
    match msg {
        CALLBACK => {
            let event = lp as u32 & 0xffff;
            match event {
                NIN_SELECT | KEY_SELECT => send("show"),
                WM_CONTEXTMENU => menu(),
                NIN_BALLOONUSERCLICK | NIN_BALLOONTIMEOUT | NIN_BALLOONHIDE => {
                    let token = TRAY.with_borrow_mut(|t| t.notices.finish());
                    if let (NIN_BALLOONUSERCLICK, Some(token)) = (event, token) {
                        send(&token);
                    }
                    notify();
                }
                _ => {}
            }
            return 0;
        }
        WM_NCDESTROY => {
            remove();
            RemoveWindowSubclass(hwnd, Some(callback), id);
        }
        WM_POWERBROADCAST if wp as u32 == PBT_APMRESUMEAUTOMATIC => send("wake"),
        m if m != 0 && m == restart => {
            TRAY.with_borrow_mut(|t| t.notices.finish());
            if !add() {
                send("show");
            }
        }
        m if m != 0 && m == reopen => send("show"),
        _ => {}
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

pub fn install(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let state = app.state::<Desktop>();
    let hwnd = app
        .get_webview_window("main")
        .ok_or("missing window")?
        .hwnd()?
        .0;
    let preference = state
        .host
        .lock()
        .map_err(|_| "service unavailable")?
        .data
        .join("notifications.enabled");
    let enabled = !state.probe && preference.symlink_metadata().is_ok_and(|m| m.is_file());
    let restart = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
    let reopen = reopen_message();
    TRAY.set(Tray {
        owner: hwnd,
        restart,
        reopen,
        testing: state.probe,
        preference,
        enabled,
        status: "正在连接办公室".into(),
        ..Default::default()
    });
    APP.set(app.handle().clone())
        .map_err(|_| "duplicate tray")?;
    if unsafe { SetWindowSubclass(hwnd, Some(callback), 114, 0) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    if !add() {
        if state.probe {
            return Err("system tray unavailable".into());
        }
        unsafe {
            MessageBoxW(
                hwnd,
                w!("系统托盘暂不可用。办公室仍可使用，关窗时会提示完全退出。"),
                w!("Consors Desktop"),
                MB_ICONWARNING,
            );
        }
    }
    Ok(())
}
