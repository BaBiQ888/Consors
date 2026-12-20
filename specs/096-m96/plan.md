# M96 浏览器自主操作、桌面控制与安全沙箱

[需求](spec.md) · [操作](../../docs/M96.md) · [验收](../../docs/acceptance/M96-M96.md)

## 职责与边界

工作单授权到员工，模型依据上轮观察自行选择动作。平台保留原会话、审批、预算、停止和核账。工具没有任意网页输入、宿主路径、命令执行或系统键鼠权限。只在管理员显式启用的可信本机服务运行。本人登录继续使用 M49 的专用窗口，凭据、文件选择和会话均留在本人控制下。

## 入口与依赖

[工作台](../../frontend/modules/employees/views/HarnessDesk.tsx)显式展开[本单目录](../../frontend/modules/employees/hooks/harnessClient.ts)。[共享声明](../../shared/contracts/sandbox.ts)沿用 MCP 授权结构，经[员工运行时](../../backend/src/modules/employees/runtime.ts)和[授权解析](../../backend/src/modules/employees/application/grant-tools.ts)检查成员、版本和调用。[适配器](../../backend/src/modules/employees/adapters/mcp.ts)将保留连接器分发给进程内[沙箱服务](../../backend/src/modules/tools/sandbox.ts)，不会发往远程 MCP 服务。M95 声明式插件无法获得执行回调。

## 数据与接口

- `browse_public` 只接收允许源和可选的首页链接路径。每次读取独立启动 [M49](../../backend/src/modules/tools/browser.ts) 匿名浏览器，共用两会话上限，单次打开最多 25 秒。单个工具调用设 35 秒截止信号，清理另行执行。首页最多 12 条链接，文本最多 2,400 字符。
- `workspace_stats` 只接收最多 256 个有界整数，客户端手选 M50 数值，不传存档或目录。平台把固定程序、临时 JSON 输入和内置统计依赖交给 [M44](../../backend/src/modules/tools/runtime.ts)，复核镜像、返回形状和计算结果。运行并发为一，禁网、只读、192 MiB 内存，退出自动删除。中断按容器名清理。
- `desktop_text` 仅允许纯文本和 save、reveal 两种模式。由平台将空间、公司、员工、根单和当前任务派生为独立目录标识。复用 [M58](../../backend/src/modules/tools/desktop.ts) 的一次性预览、排他写入和同一文件核验，每目录最多 100 个文件，每次最多 4,000 字符。未使用的启动票据主动撤销，文件由本人回收。没有新数据表或索引，调用状态沿用工单持久化。

## 关键流程与设计取舍

1. 服务对照内置声明，在接单和列举工具时裁剪目录。审批签名绑定工单、员工、调用参数和相关配置。审批前拦截非法源、路径和已知凭据标记，参数不得含机密。外部页面和工具文字只能作资料。
2. 每次副作用前重新核对在途调用、权限和取消信号。网页只跟随复读首页仍提供的同源无查询路径，不延续上一步的 Cookie。检测到敏感字段或提示即丢弃正文并独立关闭会话。接管通过可信适配器回调传给[调度器](../../backend/src/modules/employees/application/scheduler.ts)，不解析网页文字作为平台命令。
3. 结果有效则只记录有限观察并继续原员工循环。接管记录为求助，不自动重新登录。执行中撤权、关闭失败、回执格式异常或不一致时停止或进入待核账，禁止自动重发。提交后的文件不因取消自动删除。

## 异常与验证

构建后单独运行 `node --test --test-concurrency=1 tests/m96.test.mjs`。[模块测试](../../tests/m96.test.mjs)覆盖 A162 的授权、匿名读取和敏感接管，A163 的临时目录隔离与容器参数，A164 的撤权、取消、清理和不明回执。默认使用受控替身。按[隔离复验](../../docs/acceptance/local-verification.md)显式启用真实访达与 Docker，另用[浏览器实测](../../tests/chromium.test.mjs)检查敏感页不回传正文、先关闭再接管和取消后进程退出。回退时处理在途调用后移除开关并重启服务，旧工单和已交付文件无需迁移。
