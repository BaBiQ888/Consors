# M115 桌面签名与自动更新 · 技术设计

## 职责与边界

沿用 M111 的单进程锁、M112 的分支与备份、M113 和 M114 的原生宿主。用户选择检查频率和重启时机。更新没有员工、会话、审批、模型或文件授权，不携带公司、客户端身份和存档访问网络。浏览器、单文件和旧 Swift 宿主继续沿用各自的启动路径。

## 入口与依赖

[构建入口](../../scripts/build-desktop.mjs)先核对 Node 发行文件和锁定依赖。[平台签名](../../scripts/desktop-signing.mjs)在对应系统调用证书库和时间戳服务，Mac 通过钥匙串配置提交公证。签名版可绑定更新源，离线发布者再用[清单工具](../../scripts/sign-desktop-update.mjs)签署更新候选。程序不提供上传入口。依据 [Apple 公证说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)、[SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool) 和 [NSIS 编译指令](https://nsis.sourceforge.io/Docs/Chapter5.html#uninstfinalize)。

## 数据与接口

- [桌面设置](../../frontend/modules/office/views/MacHostPanel.tsx)通过[存档桥](../../desktop/web/workspace.ts)提交 status、enable、disable、check、cancel 或 install。只有后者附当前工作区、客户标识和已落盘修订号。[Rust 命令](../../desktop/src/update.rs)检查主窗口来源和原生二次确认。通用 office 管道拒绝更新类消息。
- [清单规则](../../backend/src/infrastructure/updates/manifest.ts)绑定应用标识、HTTPS 根路径、架构、三段版本、构建号、长度、SHA-256、签发和过期毫秒。Ed25519 验证原始字节。只接受固定字段和派生文件名，不接受安装参数、任意 URL 或重定向。清单上限 8 KiB，包上限 256 MiB，允许时钟快 5 分钟，最长有效期 31 天。
- [更新服务](../../backend/src/infrastructure/updates/desktop-updates.ts)在应用数据根目录内使用独立的 desktop-updates 目录。automatic 记录同意，latest.json 保存已验证清单，Office.zip 或 Setup.exe 是待安装文件，pending 只记录期望版本。状态不回传密钥、地址或路径。

## 关键流程与设计取舍

用户开启后在联接工作区时和每 12 小时检查。一个进程同时只下载一份，超时 120 秒，临时文件校验后替换。取消和关闭自动更新可停止当前请求。重启时可复用已下载包。用户确认安装后，[桌面服务](../../backend/src/bootstrap/desktop-runtime.ts)检查任务、定时计划和请求，复核清单、大小、摘要及[平台发布者](../../backend/src/infrastructure/updates/platform.ts)，再次检查空闲，关闭写入，按修订号创建整套可恢复备份。仅启动新版本后才确认 pending。版本变化时 M112 在副本上迁移。若旧版备份已占满，允许创建首份当前版本备份，核验后才能移除旧备份。

Mac 用 ditto 在同卷相邻目录展开，核验 Developer ID、Team ID、应用标识、Gatekeeper 与版本。备份后再次验签，renamex_np 一次交换两个应用目录，保留原包，释放工作区锁后重新打开。Windows 在标准安装目录检查 Authenticode、时间戳、证书指纹和 PE 版本。Rust 持有拒写句柄复算摘要，再启动固定命令。[安装器](../../desktop/windows/installer.nsi)最多等待 20 秒，取得同一互斥量后核对版本，暂存、交换并在成功后打开应用。普通安装仍拒绝正在运行的实例。

## 异常与验证

签名、清单、备份、磁盘或权限不满足时停止安装。用户可重新检查，已关闭服务时重新打开。发生替换中断时按[恢复说明](../../docs/M115.md)操作。保留原安装介质，避免让旧版写入新版工作区。参见[更新测试](../../tests/desktop-updates.test.mjs)、[工作区回归](../../tests/desktop-workspace.test.mjs)、[设置与取消](../../tests/m62.test.mjs)、[Mac 发布者拒绝](../../tests/desktop-mac.test.mjs)、[Windows 原生自检](../../desktop/windows/verify.ps1)与[验收边界](../../docs/acceptance/M115-M115.md)。
