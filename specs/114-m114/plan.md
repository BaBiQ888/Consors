# M114 Windows 兼容 · 技术设计

## 职责与边界

Windows 沿用 M111 的 Rust 宿主、同一前端和 TypeScript 服务。M111 就定义平台接口，M114 再交付 Windows 安装包。先以 Windows 11 x64 为验证目标，其他系统和架构需另有实测记录。Mac 包能运行不代表 Windows 已通过。

## 入口与依赖

采用 [Tauri 进程模型](https://v2.tauri.app/concept/process-model/)的 Windows WebView2 路径。桌面构建要区分目标架构和子进程后缀。[本机服务](../../backend/src/start.ts)中已有的 Mac 打开浏览器行为和[登录会话服务](../../scripts/macos-api.mjs)留在原平台。新代码通过平台适配器提供目录、单实例、通知、托盘、凭据、文件选择和进程清理。

## 数据与接口

共享 M111 的协议版本、能力、取消、错误和回执样本。平台不支持的动作返回明确原因，不展示成功。前端和员工领域逻辑禁止依赖盘符、POSIX 信号、Swift 消息名或 macOS 程序路径。跨平台转移公司沿用 M112 的副本语义，不复制数据库、设备身份或凭据。

## 关键流程与设计取舍

1. 在 Windows 干净构建环境用锁文件安装，核对现有 [npm 锁文件](../../package-lock.json)中的 esbuild 目标平台包、Cargo 锁文件及匹配的 Node 可执行文件。检查路径大小写、空格、中文、保留名、长路径、文件占用、重解析点及退出时子进程树回收。
2. 先试每用户安装，按 [WebView2 分发说明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)探测运行时，缺失时明确提示安装或修复。使用普通用户权限，按[宿主安全建议](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security)限制导航、来源和消息参数。
3. 在 Windows 实机验证 WebGL、显示缩放、中文输入法、键盘、拖放、托盘、通知召回原单和服务退出。用相同版本的合成工单比对 Mac 与 Web 的状态、权限、结果版本和费用。
4. 验证签名安装、覆盖升级、失败恢复和卸载。默认保留用户数据，清除需单独确认。失败时使用匹配的旧包和备份，Web 仍能独立使用。

## 异常与验证

以[传输边界](../../tests/transport-layers.test.mjs)和[打包输入](../../tests/release-inputs.test.mjs)为基线。新增 Windows 安装、系统适配与关窗复验，覆盖无预装 Node、运行时缺失、文件锁、拒绝通知、重复启动、异常断电恢复。只在实际验证的平台和架构标记通过，模拟平台结果单列。

## M114 首轮实现

- [Windows 适配器](../../desktop/src/windows.rs)探测 WebView2，使用当前会话互斥对象及 M111 的工作区文件锁。第二次启动只广播唤回窗口的固定消息。独立的内置 Node 在发送握手前进入带关闭回收标志的 Job Object。正常退出先关闭管道，最多等待十秒再清理。窗口关闭和完全退出分开确认，任务栏重建时恢复图标。
- [托盘](../../desktop/src/windows/tray.rs)在界面线程注册 Win32 子类过程。沿用 Rust 侧每两秒读取的当前公司活动摘要。系统通知默认关闭，偏好留在用户数据目录。只提示通用文案，保留当前和最新排队的通知标识。点击时按当前身份解析原单，过期或换公司均不交付旧结果。隐藏、唤醒与通知不重试写入。通知不保证逐条展示或在程序退出后持久保存。
- [文件交付](../../desktop/src/windows/delivery.rs)以系统保存框选择目标，沿用 512 KiB 正文限制。拒绝设备名、备用数据流及重解析点。独占创建同目录临时文件，写入并同步后改名。用户取消不产生文件。程序数据沿用系统本地应用目录，WebView2 页面资料单独存放，模型与工作区恢复遵守 M112 既有边界。
- [构建](../../scripts/build-desktop.mjs)区分 Mac、Windows MSVC 与 GNU。Windows 端用 Rust 锁内的 windows-sys，NSIS 生成 Unicode 安装器，Node 可执行文件和许可均按目标摘要校验。[每用户安装器](../../desktop/windows/installer.nsi)只写用户程序目录、开始菜单和 HKCU。先检查 WebView2 和互斥对象，再解包到临时子目录。替换时暂存原程序，失败尝试换回。根据构建清单逐个清理程序文件，工作区和绑定保留。签名、跨版本数据库降级和自动更新未包含在本轮。

### 构建和复验

[Windows 构建命令](../../docs/M114.md)面向原生 MSVC。Mac 交叉构建要安装 Rust 的 x86_64-pc-windows-gnu 标准库、MinGW-w64 链接器和资源编译器、NSIS，设置 CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER 为 x86_64-w64-mingw32-gcc。将 CONSORS_WINDOWS_NODE 指向校验过的官方 Windows x64 压缩包中与 LICENSE 相邻的 node.exe。使用 Node 24.10.0 执行同一构建命令。输出包含带空格的路径、安装程序、SHA256SUMS.txt 和用于自检的 Office 目录。GNU 目标需携带与 Cargo 锁匹配的 WebView2Loader.dll。

[Windows 验证任务](../../.github/workflows/desktop-windows.yml)在独立的 GitHub 托管 Windows 镜像串行验证桌面包与管道，再由[安装测试](../../desktop/windows/verify.ps1)检查静默安装、锁冲突、覆盖升级、图形自检、卸载和合成数据保留。只读检出，不上传安装包。Windows Server 上的结果、交叉构建结果和 Windows 11 实机验收分开记录。停用新入口不改变 Web 和 Mac 的构建参数。

### Windows 自检定位

自检失败只返回限定的阶段号。10–12 表示握手、工作区和会话，13 表示 WebGL2 未就绪，14–15 表示存档预览和副本，16 表示通知状态，28 表示新公司的待办基线，29 和 31–39 表示派工及回执，17–18 表示本地摘录接单和隐藏执行，19–20 表示托盘召回，21–22 表示另存和签收状态，23–26 表示备份、恢复和身份修复，27 表示附件授权，30 表示收起与退出。其余异常仍返回非零。Windows 自检最长等待 90 秒。仅当默认图形设备未通过第 13 步时，托管测试可在全新临时工作区通过 [WebView2 测试参数](https://learn.microsoft.com/microsoft-edge/webview2/concepts/webview-features-flags)再试一次 D3D11 WARP。单独记录软件图形结果，不修改用户桌面设置。

切换公司如果碰上上一轮待办查询尚未完成，[活动索引](../../backend/src/bootstrap/desktop-activity.ts)先等其结束，再清空标识并为新公司建立基线。查询返回前仍由桌面运行时复核当前工作区和身份。自检在同一公司内最多等候十次初始只读回执。派工、另存、恢复等写入均只发送一次。
