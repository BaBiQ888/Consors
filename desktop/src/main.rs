#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod service;
use service::{Host, Request};
use std::{
    fs::{self, File},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{
    Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

struct Desktop {
    host: Mutex<Host>,
    _lock: File,
    probe: bool,
    passed: AtomicBool,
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
) -> Result<bool, &'static str> {
    trusted(&window)?;
    match action.as_str() {
        "ready" => return Ok(state.probe),
        "hide" => window.hide().map_err(|_| "无法收起窗口。")?,
        "show" if state.probe => window.show().map_err(|_| "无法显示窗口。")?,
        "passed" if state.probe => {
            if window.is_visible().unwrap_or(true) {
                return Err("未隐藏窗口。");
            }
            window.show().map_err(|_| "恢复失败。")?;
            state.passed.store(true, Ordering::Release);
            println!("Consors Desktop: WebGL, service, hidden job and restore OK / import preview and copy OK / backup, restore and identity repair OK");
            window.app_handle().exit(0);
        }
        "failed" if state.probe => window.app_handle().exit(1),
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
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![office, desktop_window])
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
                eprintln!("此工作区已打开，请从程序坞返回原窗口。");
                std::process::exit(1);
            }
            app.manage(Desktop {
                host: Mutex::new(Host::new(resources()?, data)),
                _lock: lock,
                probe,
                passed: AtomicBool::new(false),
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
                    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                    .build()?;
            if probe {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(50));
                    eprintln!("桌面自检超时");
                    handle.exit(1);
                });
            }
            let handle = app.handle().clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(1));
                let state = handle.state::<Desktop>();
                if state.host.lock().is_ok_and(|mut host| host.disconnected()) {
                    let _ = window.eval("window.dispatchEvent(new Event('consors-disconnected'))");
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                #[cfg(target_os = "macos")]
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("无法打开 Consors 桌面工作台。");
    app.run(|handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
        RunEvent::Exit => {
            let state = handle.state::<Desktop>();
            if let Ok(mut host) = state.host.lock() {
                host.stop();
                if state.probe {
                    let _ = fs::remove_dir_all(&host.data);
                }
            };
            // On macOS the event loop can return zero even when exit(1) was requested.
            if state.probe && !state.passed.load(Ordering::Acquire) {
                std::process::exit(1);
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
        #[cfg(target_os = "macos")]
        for valid in [
            "tauri://localhost",
            "tauri://localhost/",
            "tauri://localhost/index.html",
        ] {
            assert!(local(&valid.parse().unwrap()));
        }
        for invalid in [
            "http://127.0.0.1:4399/",
            "https://localhost/",
            "tauri://localhost/x",
            "tauri://localhost/?x=1",
        ] {
            assert!(!local(&invalid.parse().unwrap()));
        }
    }
}
