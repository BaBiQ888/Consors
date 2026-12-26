use crate::{service::Request, trusted, Desktop};
use serde::Deserialize;
use std::{sync::atomic::Ordering, thread, time::Duration};
use tauri::{AppHandle, Manager, State, WebviewWindow};

#[derive(Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Summary {
    count: u32,
    running: u32,
    notice: Option<String>,
}

pub(crate) fn validated_name(name: &str) -> bool {
    name.ends_with(".md")
        && name.len() <= 240
        && name.len() > 3
        && !name.starts_with('.')
        && !name.chars().any(|c| {
            c.is_control()
                || r#"\/:*?"<>|"#.contains(c)
                || matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
        })
}

pub(crate) async fn main_thread<T: Send + 'static>(
    window: &WebviewWindow,
    task: impl FnOnce() -> T + Send + 'static,
) -> Result<T, &'static str> {
    let (send, receive) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            let _ = send.send(task());
        })
        .map_err(|_| "无法连接系统窗口。")?;
    receive.await.map_err(|_| "系统窗口已关闭。")
}

#[tauri::command]
pub async fn save_markdown(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    name: String,
    body: String,
) -> Result<bool, &'static str> {
    trusted(&window)?;
    if !validated_name(&name)
        || body.trim().is_empty()
        || body.len() > 512 * 1024
        || body.contains('\0')
    {
        return Err("请核对 Markdown 文件名和正文大小。");
    }
    #[cfg(any(windows, target_os = "macos"))]
    {
        let path = if state.probe {
            Some(state.host.lock().map_err(|_| "无法保存。")?.data.clone())
        } else {
            None
        };
        main_thread(&window, move || {
            crate::native::save(name, body, path.as_deref())
        })
        .await?
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    Err("当前系统暂不支持原生另存。")
}

#[tauri::command]
pub async fn desktop_alerts(
    window: WebviewWindow,
    change: bool,
) -> Result<&'static str, &'static str> {
    trusted(&window)?;
    #[cfg(any(windows, target_os = "macos"))]
    return main_thread(&window, move || crate::native::settings(change)).await;
    #[cfg(not(any(windows, target_os = "macos")))]
    Ok("unsupported")
}

pub fn route(app: &AppHandle, action: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    match action {
        "exit" => {
            app.state::<Desktop>()
                .quitting
                .store(true, Ordering::Release);
            app.exit(0);
            return;
        }
        "hide" => {
            let _ = window.hide();
            return;
        }
        #[cfg(any(windows, target_os = "macos"))]
        "quit" => return crate::native::confirm(true),
        "wake" | "preferences" => {}
        "show" | "settings" | "latest" => {}
        token if uuid::Uuid::parse_str(token).is_ok_and(|id| id.to_string() == token) => {}
        _ => return,
    }
    if !matches!(action, "wake" | "preferences") {
        #[cfg(target_os = "macos")]
        let _ = app.show();
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = window.eval(format!(
        "window.dispatchEvent(new CustomEvent('consors-desktop',{{detail:'{action}'}}))"
    ));
}

// One reader per app, independent of WebKit timers. Never launches a new
// worker or retries a mutating operation, including after waking from sleep.
pub fn monitor(app: AppHandle, window: WebviewWindow) {
    thread::spawn(move || {
        let mut last = None;
        let mut misses = 0;
        loop {
            let state = app.state::<Desktop>();
            thread::sleep(Duration::from_millis(if state.probe { 250 } else { 2000 }));
            if state.quitting.load(Ordering::Acquire) {
                break;
            }
            let Ok(mut host) = state.host.lock() else {
                break;
            };
            let disconnected = host.disconnected();
            let poll = host.submit(Request::poll());
            drop(host);
            if disconnected {
                let _ = window.eval("window.dispatchEvent(new Event('consors-disconnected'))");
            }
            let next = poll
                .and_then(|reply| tauri::async_runtime::block_on(reply.wait()))
                .ok()
                .and_then(|value| serde_json::from_value::<Summary>(value).ok());
            if next.is_none() {
                misses = (misses + 1).min(4);
                if !disconnected && misses < 3 {
                    continue;
                }
            } else {
                misses = 0;
            }
            if next != last || disconnected || misses == 3 {
                let (count, running, token) = match &next {
                    Some(row) => (
                        row.count as i32,
                        row.running as i32,
                        row.notice
                            .as_deref()
                            .and_then(|s| uuid::Uuid::parse_str(s).ok())
                            .map(|id| id.to_string())
                            .unwrap_or_default(),
                    ),
                    None => (-1, 0, String::new()),
                };
                #[cfg(any(windows, target_os = "macos"))]
                let _ =
                    app.run_on_main_thread(move || crate::native::update(count, running, &token));
                last = next;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn markdown_is_a_name_not_a_path() {
        assert!(validated_name("活动稿 V2.md"));
        for name in [
            "../稿件.md",
            "/tmp/a.md",
            "a\\b.md",
            "a.md.exe",
            "a\u{202e}md.md",
            ".md",
            "a\0.md",
        ] {
            assert!(!validated_name(name));
        }
    }
}
