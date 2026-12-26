use super::{route, Desktop};
use std::{
    ffi::{c_char, CStr, CString},
    path::Path,
    sync::OnceLock,
};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    App, AppHandle, Manager,
};

// All calls into AppKit run on the main thread. Swift borrows buffers for
// the duration of the call only. No path, command or URL comes from a page.
static APP: OnceLock<AppHandle> = OnceLock::new();
extern "C" {
    fn office_install(probe: bool, callback: extern "C" fn(*const c_char));
    fn office_status(count: i32, running: i32, token: *const c_char);
    fn office_probe() -> bool;
    fn office_confirm(exit: bool);
    fn office_upgrade() -> bool;
    fn office_settings(change: bool) -> i32;
    fn office_save(
        name: *const c_char,
        bytes: *const u8,
        length: usize,
        test: *const c_char,
    ) -> i32;
}

extern "C" fn native_event(input: *const c_char) {
    if let (Some(app), Ok(action)) = (APP.get(), unsafe { CStr::from_ptr(input) }.to_str()) {
        route(app, action);
    }
}

pub fn install(app: &mut App) -> tauri::Result<()> {
    let quit = MenuItemBuilder::with_id("quit", "退出 Consors…")
        .accelerator("Cmd+Q")
        .build(app)?;
    let settings = MenuItemBuilder::with_id("settings", "桌面设置…")
        .accelerator("Cmd+,")
        .build(app)?;
    let office = SubmenuBuilder::new(app, "Consors")
        .about_with_text("关于 Consors", None)
        .separator()
        .item(&settings)
        .text("latest", "查看最新待办")
        .separator()
        .hide_with_text("隐藏 Consors")
        .hide_others_with_text("隐藏其他应用")
        .show_all_with_text("全部显示")
        .separator()
        .item(&quit)
        .build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .undo_with_text("撤销")
        .redo_with_text("重做")
        .separator()
        .cut_with_text("剪切")
        .copy_with_text("复制")
        .paste_with_text("粘贴")
        .select_all_with_text("全选")
        .build()?;
    let windows = SubmenuBuilder::new(app, "窗口")
        .text("show", "显示办公室")
        .minimize_with_text("最小化")
        .fullscreen_with_text("切换全屏")
        .close_window_with_text("收起到菜单栏")
        .build()?;
    app.set_menu(
        MenuBuilder::new(app)
            .items(&[&office, &edit, &windows])
            .build()?,
    )?;
    app.on_menu_event(|handle, event| {
        let id = event.id().as_ref();
        if matches!(id, "quit" | "latest" | "settings" | "show") {
            route(handle, id);
        }
    });
    let _ = APP.set(app.handle().clone());
    unsafe { office_install(app.state::<Desktop>().probe, native_event) };
    Ok(())
}

pub fn probe() -> bool {
    unsafe { office_probe() }
}

pub fn upgrade() -> bool {
    unsafe { office_upgrade() }
}

pub fn confirm(exit: bool) {
    unsafe { office_confirm(exit) };
}

pub fn update(count: i32, running: i32, token: &str) {
    if let Ok(value) = CString::new(token) {
        unsafe { office_status(count, running, value.as_ptr()) };
    }
}

pub fn settings(change: bool) -> &'static str {
    match unsafe { office_settings(change) } {
        1 => "asking",
        2 => "on",
        3 => "denied",
        4 => "error",
        _ => "off",
    }
}

pub fn save(name: String, body: String, probe: Option<&Path>) -> Result<bool, &'static str> {
    let filename = CString::new(name).map_err(|_| "文件名无效。")?;
    let path = probe.map(|p| p.join("sample.md"));
    let special = path
        .as_ref()
        .map(|p| CString::new(p.as_os_str().as_encoded_bytes()).unwrap());
    let code = unsafe {
        office_save(
            filename.as_ptr(),
            body.as_ptr(),
            body.len(),
            special.as_ref().map_or(std::ptr::null(), |p| p.as_ptr()),
        )
    };
    if let Some(file) = path {
        if std::fs::read(file).as_deref().ok() != Some(body.as_bytes()) {
            return Err("保存回读失败。");
        }
    }
    match code {
        0 => Ok(false),
        1 => Ok(true),
        _ => Err("无法保存，请检查文件位置、权限及剩余空间。"),
    }
}
