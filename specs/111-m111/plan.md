# M111 桌面运行与启动 · 技术设计

[桌面路线图](../../docs/roadmap/M111-M114.md) · [验收条件](../../docs/acceptance/M111-M114.md)

## 职责与边界

已用 Tauri 2 和 Rust 实现[本地试用版](../../docs/M111.md)。目前仅验证 Apple Silicon Mac。桌面负责应用生命周期和本机传输，不拥有员工权限、工作状态或费用。M62 的 [Swift 应用](../../mac/Consors.swift)与[构建脚本](../../scripts/build-mac.mjs)继续可用。试验包独立标识、独立数据目录，不能覆盖旧版。

## 入口与依赖

- [构建脚本](../../scripts/build-desktop.mjs)核对 Node 原始可执行文件、许可和锁定版本。按白名单装入编译后的 ESM、工作线程、共享契约和浏览器子集，收集第三方声明，临时签名后校验。源码包只收录桌面源码和配置，网页沿用原 npm 命令。依赖清单见 [Cargo 版本](../../desktop/Cargo.toml)和[来源说明](../../THIRD_PARTY_NOTICES.md)。
- [Rust 宿主](../../desktop/src/main.rs)加载[应用配置](../../desktop/tauri.conf.json)和[内置页](../../desktop/web/index.html)。[窗口启动](../../desktop/web/start.ts)先协商[公开会话](../../shared/contracts/session.ts)，再载入同一个[前端入口](../../frontend/app/main.tsx)。[网页构建](../../scripts/build-frontend.mjs)只在桌面模式打入原生适配。
- [页面传输](../../frontend/infrastructure/transport/http.ts)按[安装的客户端接口](../../frontend/infrastructure/transport/desktop.ts)使用[桌面通道](../../desktop/web/client.ts)。[Mac 面板](../../frontend/modules/office/views/MacHostPanel.tsx)和[助手动作](../../frontend/modules/employees/application/business/organization.ts)沿用用户审批，旧版文件桥与临时窗口仍限原来源。
- [子进程管理](../../desktop/src/service.rs)按包内相对路径运行 Node。[桌面服务](../../backend/src/bootstrap/desktop.ts)复用[服务装配](../../backend/src/bootstrap/services.ts)和[网关](../../backend/src/http/handler.ts)，仅启用默认 SQLite，独立于[普通服务启动](../../backend/src/start.ts)。模型配置沿用本机文件，[M112](../112-m112/plan.md)在开启服务前完成工作区配对。系统凭据存储仍待实现。

## 数据与接口

采用[内置子进程](https://v2.tauri.app/develop/sidecar/)模式，由 Rust 标准库直接创建子进程并持有专用管道。桌面模式不对外提供 HTTP 监听，不探测或接管已有的 4398、4399 服务。保留浏览器原有的同源、请求体限制和凭据校验。

| 通道 | 当前契约与限制 |
| --- | --- |
| 页面到 Rust | 仅允许包内主窗口协商会话、收起窗口和调用已登记的页面业务。窗口恢复由系统负责，原生自检操作仅在临时测试模式有效。文件选择和系统通知见 [M113](../113-m113/plan.md)。按[窗口权限](https://v2.tauri.app/security/capabilities/)和来源逐次检查，禁止远程导航、任意 URL 转发、执行命令和任意路径读写 |
| Rust 到子进程 | 启动时协商协议版本、构建版本、实例编号和能力。参数和可执行文件由包内清单确定。工作目录在用户数据区，环境按需传入，不加载仓库或启动目录中的个人配置 |
| 业务请求与回执 | 每帧校验长度、版本、实例、请求编号、动作及参数。[通道控制器](../../backend/src/bootstrap/desktop-channel.ts)只映射[路由策略](../../backend/src/http/routes.ts)中标记为页面的[接口](../../shared/contracts/api.ts)，在服务内适配到原网关，服务持有凭据并校验会话和授权。禁止映射节点、支付回调和开放应用专用接口。回执须匹配请求、实例和业务版本 |
| 取消与流式响应 | 保留原取消信号、响应字节限额和业务回执。大响应按序传输并施加背压。管道分帧不得扩大原接口上限。禁止把含凭据或正文的报文当作日志 |

## 关键流程与设计取舍

1. 先锁定工作目录，再启动唯一子进程。从程序坞重新打开时显示并聚焦原窗口。直接启动第二个二进制进程会因目录被锁定而退出。启动显示等待提示，加载成功进入办公室，异常显示重新连接入口。子进程就绪后才可派工，缺少模型时进入连接引导。启动失败可重试。离线页从原入口单独打开。
2. 首个样机以 30 秒启动超时、一次在途启动、单实例最多 16 个在途业务请求为试验值。Rust 最多保留 24 个待回执项，读取与取消可使用预留位置。用同一份合成材料测量后调整。隐藏时暂停 3D 渲染，保留已接单的服务工作。
3. 退出关闭写入管道，等服务关闭后释放锁。试用版最多等待 10 秒，超时只终止本应用持有的子进程。当前无退出挽留对话框，草稿须先手动保存。父进程消失时子进程检测管道关闭并停止。异常断连更换实例，拒绝旧回执，不自动重发业务请求。
4. 请求使用四字节大端长度前缀，整帧最多 36 MiB，业务原始字节仍受各接口上限约束。服务端沿用网关生成完整 JSON 的方式，按需逐次返回不超过 64 KiB 的原始字节，校验偏移并释放已读结果。未读取完的请求最多保留 180 秒。回执逐行传输，每帧最多 256 KiB。内存仍包含当前完整响应，尚未做长期压力测试。
5. 业务请求沿用原版本、预算、授权、员工队列和回执核账。配置变化使旧页面凭据失效。页面只得到本次配置的随机编号，实际网关令牌留在子进程。断开后由用户刷新，禁止客户端自行补发。

## 本地语音预览

离线页与桌面内容安全策略将媒体来源限定为 `blob:`，供形象编辑器播放用户选中的本地语音文件。保持已有网络和权限边界，不申请麦克风。桌面系统的音频解码和本机语音可用性需分别实测。见[验证范围](../../docs/acceptance/office-performance.md)。

## 异常与验证

[现有宿主测试](../../tests/m62.test.mjs)、[传输校验](../../tests/transport-layers.test.mjs)和[前后端分离测试](../../tests/split.test.mjs)作为兼容基线。[管道与受控模型](../../tests/desktop.test.mjs)、[图形窗口](../../desktop/web/verify.ts)和[双端联调](../../tests/desktop-mac.test.mjs)的实测范围见验收记录。完整复验应覆盖无系统 Node、路径含空格和中文、重复启动、版本不符、进程中断、伪造来源、悬挂请求及关窗后收取结果。核对浏览器、双击页和独立同步站仍能按原方式使用。记录冷启动至首次可交互、隐藏前后 CPU 与内存、包体和进程退出情况。
