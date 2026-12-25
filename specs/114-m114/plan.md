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
