use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tokio::sync::oneshot;
use uuid::Uuid;

const DISCONNECTED: &str = "本机服务已断开。请重新连接，并先核对原单。";
const BUSY: &str = "本机服务正忙，请稍后再试。";
const BUILD: &str = env!("CARGO_PKG_VERSION");
type Reply = Result<Value, &'static str>;

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Update,
    Activity,
    Workspace,
    Session,
    Open,
    Read,
    Cancel,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub kind: Kind,
    id: String,
    input: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    v: u8,
    build: String,
    instance: String,
    seq: u64,
    kind: Kind,
    id: String,
    result: Value,
}

struct Pending {
    id: String,
    kind: Kind,
    reply: oneshot::Sender<Reply>,
}

type Calls = Arc<Mutex<HashMap<u64, Pending>>>;

struct Process {
    #[cfg(windows)]
    _job: Option<std::os::windows::io::OwnedHandle>,
    child: Child,
    writer: mpsc::SyncSender<Vec<u8>>,
    calls: Calls,
    instance: String,
    seq: u64,
}

pub struct Host {
    pub root: PathBuf,
    pub updates: bool,
    pub data: PathBuf,
    process: Option<Process>,
}

pub struct Receipt {
    calls: Calls,
    seq: u64,
    receiver: oneshot::Receiver<Reply>,
    timeout: Duration,
}

impl Receipt {
    pub async fn wait(mut self) -> Reply {
        match tokio::time::timeout(self.timeout, &mut self.receiver).await {
            Ok(Ok(value)) => value,
            _ => Err(DISCONNECTED),
        }
    }
}

impl Drop for Receipt {
    fn drop(&mut self) {
        if let Ok(mut calls) = self.calls.lock() {
            calls.remove(&self.seq);
        }
    }
}

fn receive(output: impl Read, calls: &Calls, instance: &str) {
    let mut reader = BufReader::new(output);
    loop {
        let mut line = Vec::new();
        if reader
            .by_ref()
            .take(256 * 1024)
            .read_until(b'\n', &mut line)
            .is_err()
            || line.last() != Some(&b'\n')
        {
            break;
        }
        let Ok(frame) = serde_json::from_slice::<Frame>(&line) else {
            break;
        };
        if frame.v != 1 || frame.instance != instance || frame.build != BUILD {
            break;
        }
        let Ok(mut active) = calls.lock() else { break };
        if let Some(pending) = active.remove(&frame.seq) {
            if frame.id != pending.id || frame.kind != pending.kind {
                break;
            }
            let _ = pending.reply.send(if frame.result.is_null() {
                Err("请求被拒绝或配置已变化，请刷新工作台后核对。")
            } else {
                Ok(frame.result)
            });
        }
    }
    if let Ok(mut active) = calls.lock() {
        active.clear();
    }
}

impl Request {
    pub fn poll() -> Self {
        Self {
            kind: Kind::Activity,
            id: Uuid::new_v4().simple().to_string(),
            input: serde_json::json!({"op":"poll"}),
        }
    }

    pub fn update(action: &str, binding: Option<Value>) -> Self {
        Self {
            kind: Kind::Update,
            id: Uuid::new_v4().simple().to_string(),
            input: serde_json::json!({"action":action,"binding":binding}),
        }
    }

    pub fn internal(&self) -> bool {
        self.kind == Kind::Update || self.kind == Kind::Activity && self.input["op"] != "resolve"
    }
}

impl Host {
    pub fn new(root: PathBuf, data: PathBuf) -> Self {
        Self {
            root,
            updates: false,
            data,
            process: None,
        }
    }

    fn launch(&self) -> std::io::Result<Process> {
        let instance = Uuid::new_v4().simple().to_string();
        let mut command = Command::new(self.root.join(if cfg!(windows) {
            "node.exe"
        } else {
            "../MacOS/node"
        }));
        command
            .current_dir(&self.data)
            .arg(self.root.join("runtime/backend/dist/bootstrap/desktop.js"))
            .env_clear()
            .env("CONSORS_DESKTOP_INSTANCE", &instance)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if self.updates {
            if let Some(config) = option_env!("CONSORS_DESKTOP_UPDATES") {
                command.env("CONSORS_DESKTOP_UPDATES", config);
            }
        }
        for name in [
            "HOME",
            "TMPDIR",
            "TEMP",
            "TMP",
            "SystemRoot",
            "USERPROFILE",
            "LOCALAPPDATA",
            "APPDATA",
        ] {
            if let Some(value) = std::env::var_os(name) {
                command.env(name, value);
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command.spawn()?;
        #[cfg(windows)]
        let job = crate::windows::contain(&child).inspect_err(|_| {
            let _ = child.kill();
            let _ = child.wait();
        })?;
        let mut input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        let (writer, incoming) = mpsc::sync_channel::<Vec<u8>>(24);
        let calls = Calls::default();
        let readers = calls.clone();
        let expected = instance.clone();
        thread::spawn(move || receive(output, &readers, &expected));
        thread::spawn(move || {
            for bytes in incoming {
                if input
                    .write_all(&(bytes.len() as u32).to_be_bytes())
                    .is_err()
                    || input.write_all(&bytes).is_err()
                {
                    break;
                }
            }
        });
        Ok(Process {
            #[cfg(windows)]
            _job: Some(job),
            child,
            writer,
            calls,
            instance,
            seq: 0,
        })
    }

    pub fn submit(&mut self, request: Request) -> Result<Receipt, &'static str> {
        let Request { kind, id, input } = request;
        if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) || !input.is_object() {
            return Err("无效的桌面请求。");
        }
        let handshake = kind == Kind::Workspace && input["op"] == "status";
        if let Some(process) = self.process.as_mut() {
            if process
                .child
                .try_wait()
                .map_err(|_| DISCONNECTED)?
                .is_some()
            {
                // Leave the exit for the window monitor unless this is a fresh handshake.
                // A status poll can arrive before the monitor's next tick.
                if !handshake {
                    return Err(DISCONNECTED);
                }
                self.process = None;
            }
        }
        // Only a fresh page handshake may start a process. Never replay a write.
        if self.process.is_none() && handshake {
            self.process = Some(
                self.launch()
                    .map_err(|_| "无法启动内置服务，请检查应用包。")?,
            );
        }
        let worker = self.process.as_mut().ok_or(DISCONNECTED)?;
        let mut calls = worker.calls.lock().map_err(|_| DISCONNECTED)?;
        if calls.len() >= 24 || (kind == Kind::Open && calls.len() >= 16) {
            return Err(BUSY);
        }
        worker.seq += 1;
        let seq = worker.seq;
        let bytes = serde_json::to_vec(&serde_json::json!({
            "v":1, "build": BUILD, "instance": worker.instance, "seq": seq,
            "id":id, "kind":kind, "input":input
        }))
        .map_err(|_| DISCONNECTED)?;
        if bytes.len() > 36 * 1024 * 1024 {
            return Err("资料太大。");
        }
        let (reply, receiver) = oneshot::channel();
        worker.writer.try_send(bytes).map_err(|_| BUSY)?;
        calls.insert(seq, Pending { id, kind, reply });
        Ok(Receipt {
            calls: worker.calls.clone(),
            seq,
            receiver,
            timeout: Duration::from_secs(
                if matches!(kind, Kind::Open | Kind::Workspace | Kind::Update) {
                    180
                } else {
                    30
                },
            ),
        })
    }

    pub fn disconnected(&mut self) -> bool {
        if self
            .process
            .as_mut()
            .is_some_and(|p| matches!(p.child.try_wait(), Ok(Some(_))))
        {
            self.process = None;
            return true;
        }
        false
    }

    pub fn stop(&mut self) {
        let Some(mut process) = self.process.take() else {
            return;
        };
        drop(process.writer);
        let until = Instant::now() + Duration::from_secs(10);
        while Instant::now() < until {
            if let Ok(Some(_)) = process.child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(30));
        }
        let _ = process.child.kill();
        let _ = process.child.wait();
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poll_after_exit_preserves_one_disconnect_notification() {
        let mut child = Command::new(std::env::current_exe().unwrap())
            .arg("--list")
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        assert!(child.wait().unwrap().success());
        let mut host = Host::new(PathBuf::new(), PathBuf::new());
        let (writer, _rx) = mpsc::sync_channel(1);
        host.process = Some(Process {
            #[cfg(windows)]
            _job: None,
            child,
            writer,
            calls: Calls::default(),
            instance: "exited".into(),
            seq: 0,
        });
        let result = host.submit(Request {
            kind: Kind::Open,
            id: "a".repeat(32),
            input: serde_json::json!({}),
        });
        assert!(matches!(result, Err(DISCONNECTED)));
        assert!(host.disconnected());
        assert!(!host.disconnected());
    }

    #[test]
    fn mismatched_replies_never_resolve_requests() {
        for (instance, seq, kind, id, valid) in [
            ("current", 7, "open", "a", true),
            ("previous", 7, "open", "a", false),
            ("current", 6, "open", "a", false),
            ("current", 7, "read", "a", false),
            ("current", 7, "open", "b", false),
        ] {
            let (reply, mut rx) = oneshot::channel();
            let calls = Calls::default();
            calls.lock().unwrap().insert(
                7,
                Pending {
                    id: "a".into(),
                    kind: Kind::Open,
                    reply,
                },
            );
            let frame = serde_json::json!({
                "v":1, "build": BUILD, "instance": instance, "seq": seq, "id":id, "kind":kind, "result":{}
            });
            receive(format!("{frame}\n").as_bytes(), &calls, "current");
            assert_eq!(rx.try_recv().is_ok(), valid);
            assert!(calls.lock().unwrap().is_empty());
        }
    }
}
