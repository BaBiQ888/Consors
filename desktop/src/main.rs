#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
use mac as native;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as native;
mod service;
mod system;
mod update;
use update::desktop_update;
#[cfg(any(windows, test))]
mod windows_rules;
use service::{Host, Request};
use std::{
    fs::{self, File},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};
use system::{desktop_alerts, route, save_markdown};
use tauri::{
    Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

struct Desktop {
    host: Mutex<Host>,
    _lock: File,
    probe: bool,
    passed: AtomicBool,
    failed_step: AtomicU8,
    quitting: AtomicBool,
    updating: AtomicBool,
}

fn local(url: &tauri::Url) -> bool {
    let origin = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    url.as_str() == origin
        || url.as_str() == format!("{origin}/")
        || url.as_str() == format!("{origin}/index.html")
}

fn trusted(window: &WebviewWindow) -> Result<(), &'static str> {
    if window.label() == "main" && window.url().is_ok_and(|url| local(&url)) {
        Ok(())
    } else {
        Err("请使用内置工作台。")
    }
}

#[tauri::command]
async fn office(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    request: Request,
) -> Result<serde_json::Value, &'static str> {
    trusted(&window)?;
    if request.internal() {
        return Err("此操作仅限宿主。");
    }
    let reply = state
        .host
        .lock()
        .map_err(|_| "服务不可用。")?
        .submit(request)?;
    reply.wait().await
}

#[tauri::command]
async fn desktop_window(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    action: String,
    step: Option<u8>,
) -> Result<bool, &'static str> {
    trusted(&window)?;
    match action.as_str() {
        "windows" => return Ok(cfg!(windows)),
        "ready" => return Ok(state.probe),
        "hide" => {
            #[cfg(any(windows, target_os = "macos"))]
            if state.probe {
                system::main_thread(&window, || native::confirm(false)).await?;
            } else {
                window
                    .run_on_main_thread(|| native::confirm(false))
                    .map_err(|_| "无法收起窗口。")?;
            }
            #[cfg(not(any(windows, target_os = "macos")))]
            window.hide().map_err(|_| "无法收起窗口。")?;
        }
        "show" | "settings" | "wake" if state.probe => route(window.app_handle(), &action),
        #[cfg(any(windows, target_os = "macos"))]
        "inbox" if state.probe => return system::main_thread(&window, native::probe).await,
        "passed" if state.probe => {
            if window.is_visible().unwrap_or(true) {
                return Err("未隐藏窗口。");
            }
            window.show().map_err(|_| "恢复失败。")?;
            state.passed.store(true, Ordering::Release);
            println!("Consors Desktop: WebGL, service, hidden job and restore OK / import preview and copy OK / backup, restore and identity repair OK / menu, pending order and Markdown OK / attachment consent OK");
            #[cfg(any(windows, target_os = "macos"))]
            window
                .run_on_main_thread(|| native::confirm(true))
                .map_err(|_| "退出失败。")?;
            #[cfg(not(any(windows, target_os = "macos")))]
            window.app_handle().exit(0);
        }
        "failed" if state.probe => {
            let code = step.filter(|n| (10..=39).contains(n)).unwrap_or(1);
            state.failed_step.store(code, Ordering::Release);
            window.app_handle().exit(1);
        }
        _ => return Err("不支持此操作。"),
    }
    Ok(true)
}

fn resources() -> std::io::Result<PathBuf> {
    let executable = std::env::current_exe()?;
    let dir = executable.parent().ok_or(std::io::ErrorKind::NotFound)?;
    Ok(if cfg!(target_os = "macos") {
        dir.join("../Resources")
    } else {
        dir.to_owned()
    })
}

fn main() {
    let probe = std::env::args().nth(1).as_deref() == Some("--self-test");
    #[cfg(windows)]
    let _instance = windows::preflight(probe);
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            office,
            desktop_window,
            save_markdown,
            desktop_alerts,
            desktop_update
        ])
        .setup(move |app| {
            let data = if probe {
                std::env::temp_dir().join(format!("consors-check-{}", uuid::Uuid::new_v4()))
            } else {
                app.path().app_local_data_dir()?
            };
            let mut directory = fs::DirBuilder::new();
            directory.recursive(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::DirBuilderExt;
                directory.mode(0o700);
            }
            directory.create(&data)?;
            let lock = File::options()
                .create(true)
                .truncate(false)
                .read(true)
                .write(true)
                .open(data.join("office.lock"))?;
            if lock.try_lock().is_err() {
                #[cfg(windows)]
                windows::reopen(probe);
                #[cfg(not(windows))]
                eprintln!("此工作区已打开，请从程序坞返回原窗口。");
                std::process::exit(1);
            }
            #[cfg(windows)]
            let profile = data.join("WebView2");
            let mut host = Host::new(resources()?, data);
            host.updates = !probe;
            app.manage(Desktop {
                host: Mutex::new(host),
                updating: AtomicBool::new(false),
                _lock: lock,
                probe,
                passed: AtomicBool::new(false),
                failed_step: AtomicU8::new(1),
                quitting: AtomicBool::new(false),
            });
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Consors · 我的办公室")
                    .inner_size(1200.0, 790.0)
                    .min_inner_size(720.0, 500.0)
                    .center()
                    .devtools(false)
                    .incognito(probe)
                    .disable_drag_drop_handler()
                    .on_navigation(local)
                    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
            #[cfg(windows)]
            let window = window.data_directory(profile);
            let window = window.build()?;
            if probe {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(if cfg!(windows) { 90 } else { 50 }));
                    eprintln!("桌面自检超时");
                    handle.exit(1);
                });
            }
            #[cfg(any(windows, target_os = "macos"))]
            native::install(app)?;
            system::monitor(app.handle().clone(), window);
            Ok(())
        })
        .on_window_event(|_window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                #[cfg(any(windows, target_os = "macos"))]
                {
                    api.prevent_close();
                    native::confirm(false);
                }
            }
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|_| {
            #[cfg(windows)]
            windows::startup_error(probe);
            eprintln!("无法打开 Consors 桌面工作台。");
            std::process::exit(1);
        });
    app.run(|handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => route(handle, "show"),
        #[cfg(any(windows, target_os = "macos"))]
        RunEvent::ExitRequested { api, .. } => {
            let state = handle.state::<Desktop>();
            if !state.probe && !state.quitting.load(Ordering::Acquire) {
                api.prevent_exit();
                native::confirm(true);
            }
        }
        RunEvent::Exit => {
            #[cfg(windows)]
            windows::remove();
            let state = handle.state::<Desktop>();
            state.quitting.store(true, Ordering::Release);
            if let Ok(mut host) = state.host.lock() {
                host.stop();
                if state.probe {
                    let _ = fs::remove_dir_all(&host.data);
                }
            };
            #[cfg(target_os = "macos")]
            if state.updating.load(Ordering::Acquire) {
                let _ = state._lock.unlock();
                update::relaunch();
            }
            // On macOS the event loop can return zero even when exit(1) was requested.
            if state.probe && !state.passed.load(Ordering::Acquire) {
                std::process::exit(state.failed_step.load(Ordering::Acquire).into());
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_bundled_main_page() {
        #[cfg(windows)]
        for valid in [
            "http://tauri.localhost/",
            "http://tauri.localhost/index.html",
        ] {
            assert!(local(&valid.parse().unwrap()));
        }
        #[cfg(target_os = "macos")]
        for valid in [
            "tauri://localhost",
            "tauri://localhost/",
            "tauri://localhost/index.html",
        ] {
            assert!(local(&valid.parse().unwrap()));
        }
        for invalid in [
            "http://tauri.localhost/index.html?x",
            "http://tauri.localhost.evil/",
            "http://127.0.0.1:4399/",
            "https://localhost/",
            "tauri://localhost/x",
            "tauri://localhost/?x=1",
        ] {
            assert!(!local(&invalid.parse().unwrap()));
        }
    }
}
