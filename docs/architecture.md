# Consors 0.100 · 从入口到数据落点

[迭代约定](architecture/iteration.md) · [模块依赖表](architecture/modules.md) · [M1–M114 设计](../specs/README.md) · [复验清单](acceptance/README.md)

## M111–M114 桌面客户端规划

[Mac 试用版](M111.md)由 Rust 和 Tauri 2 管理窗口和子进程。[桌面启动](../desktop/src/main.rs)经私有管道连接[内置服务](../backend/src/bootstrap/desktop.ts)，计划在 Windows 复用相同的宿主接口。[桌面工作区](../specs/112-m112/plan.md)将页面存档与员工、值班和文件仓储按同一时间点备份，Web 导入只创建独立副本。业务界面和原 TypeScript 服务保持共用，桌面与浏览器只在入口、传输和本机数据目录上区分。现有 [Swift 客户端](M62.md)继续使用原构建与隔离方式。目前仅在 Apple Silicon Mac 完成[部分验证](acceptance/M111-M114.md)。

## M101–M110 公司助手与业务工具

[58 项业务清单](architecture/business-tools.md)对照原入口、目录动作、专用工具与授权范围。工作台只管理可见入口。公司助手从共用的原生工具契约发现动作，逐项读取参数。执行由原业务模块和服务承担。

[公司助手](../frontend/modules/employees/views/CompanyAssistant.tsx)在当前可写公司内发起管理会话。[原生工具契约](../shared/contracts/company-assistant.ts)由前后端共用，管理身份通过公司预算队列按轮调用模型。普通员工和插件没有管理工具。人员、组织与能力变更由[领域操作](../frontend/modules/employees/application/companyTools.ts)应用于草稿。确认后，浏览器写入原公司存档和插件目录。

[提交与回执](../frontend/modules/employees/application/companyAssistant.ts)先核对组织版本并收紧旧单，再按已有即时派工契约提交新单，员工使用各自会话。组织保存、权限同步、接单分别核对。已接单的任务由后台继续执行。

[业务工具分发](../frontend/modules/employees/application/companyActions.ts)把模型选择映射到公司草稿、知识服务、主管受限决策、项目与会议、工单及周期、文件与应用、经营账本。只向模型返回必要观察。确认绑定当前版本与目标，已发未明的动作留待核账，禁止自动重发。知识库升级与应用回执兼容见[验收与回退](acceptance/M101-M110.md)。

[日常导航](../frontend/app/hooks/useCompanySurface.ts)只控制可见入口。[功能归属](../frontend/app/workbench/destinations.ts)与功能注册表逐项匹配，完整模式保留原工作台。授权始终由原业务规则与服务复查。

## 办公室与员工入口

[头顶菜单](../frontend/app/views/HeadActions.tsx)根据姓名牌投影或场景命中选择员工。[聊天](../frontend/modules/employees/hooks/useStaffChat.ts)将单条消息交由既有 modelFor 送至值班队列，沿用员工会话、计费和回执。没有额外的聊天服务或持久化表。

[场景手势](../frontend/app/hooks/useOfficeInteraction.ts)只解析交互对象和草稿。[员工侧栏](../frontend/app/views/OfficeNote.tsx)沿用 M88 私聊授权、M76 状态和 M81 原入口验收。工作台按名称打开业务模块。前端只提交用户授权的资料、目标和范围。新自主单由[执行策略](../frontend/modules/employees/application/executionPolicy.ts)补齐协议所需的内部保护值，服务端负责决策调度、计费和停止。详见[交互设计](../specs/088-m88/plan.md)。

## M94–M100 员工工具、知识和开放接口

[路由评测](M94.md)使用隔离的合成工单。实际发送要求另行确认。[插件](M95.md)、[沙箱](M96.md)和[知识检索](M98.md)进入员工工具目录，受同一次派工与每轮决策约束。[企业投递](M97.md)由办公面板逐次审批，未知回执保留待核对状态。

[设备交接](M99.md)从同账号的短期授权定位原单。[开放应用](M100.md)从应用授权定位本应用的根单。两者在网关分开鉴权，均经原员工服务读写。设备不能借交接管理 SDK 工单，应用也不能索取工作台快照。

## M91–M93 运行基础设施

[数据库层](../specs/091-m91/plan.md)按域持锁，失去连接停止运行组。[统一队列](../specs/092-m92/plan.md)只在待执行阶段回收过期位置。[运行观测](../specs/093-m93/plan.md)从执行内核读取耗时，由装配层提供脱敏编号和可选采样。见[数据库](M91.md)、[限额](M92.md)和[诊断](M93.md)。

## M89 自主协商与 M90 长期记忆

[协商工具](../specs/089-m89/plan.md)沿用邀请和同一员工调度器，按原分项记录取舍。[分层记忆](../specs/090-m90/plan.md)只从当前获准目录选择摘要。两者共用员工身份，授权独立。入口只投影状态。[协商说明](M89.md) · [升级与回退](M90.md)

## M88 全入口自主执行与统一决策循环深化

[入口选择](architecture/entry-mode.md)和[目标授权](architecture/entry-goals.md)将工作交给同一员工调度器。[来源界面](architecture/entry-feedback-ui.md)按需查询等待问题，[服务端](architecture/entry-feedback.md)核对原单再提交证据。见[跨入口联调](architecture/loop-parity.md)与[使用指南](M88.md)。

## M87 真实模型接入验证与自主行为评测平台

[评测模块](../specs/087-m87/plan.md)从命令行创建独立员工工作单。基线与获准模型复用相同调度、工具和预算。输出的脱敏 JSON 可在[离线工作台](architecture/evaluation-viewer.md)对比。见[运行指南](guides/evaluation.md)。

## 后端工程

[TypeScript 与分层](development/backend-typescript.md)说明运行时控制器、会话服务、领域接口和持久化适配器。`backend/src/` 的目录结构在 `backend/dist/` 里保持一致。前端直接引用契约源码，Node 进程加载 `shared/dist/contracts/`。独立运行包保留各自所需的 ESM，源码包不带这两处产物。

## M86 开放平台与 SDK

[独立客户端](architecture/sdk.md)通过[本机版本化接口](architecture/open-api.md)连接员工工作单。管理员限定应用和员工，平台负责授权、调度、恢复与费用。订阅按版本返回单项状态。见[设计与回退](../specs/086-m86/plan.md)。

## M85 存储与运行性能治理

[模块设计](../specs/085-m85/plan.md)连接[工作正文](architecture/work-payloads.md)、[入口索引](architecture/entry-index.md)、[工作区文件](architecture/file-storage.md)、[迁移与恢复](architecture/storage-migration.md)和[负载测量](architecture/storage-probe.md)。员工继续使用原执行与授权契约。

## M84 事件驱动与自主唤醒

[模块设计](../specs/084-m84/plan.md)连接[等待工具](architecture/wake-tools.md)、[限速与计时](architecture/wake-clock.md)、[状态与入口](architecture/wake-status.md)和[人工操作](architecture/wake-desk.md)。订阅随工作单提交，沿用 M80 的员工执行位。平台只提供观察，员工自己选择下一步。

## M83 统一工具与插件生态

[模块设计](../specs/083-m83/plan.md)连接[插件清单](architecture/tool-install.md)、[技能及 MCP 版本](architecture/tool-revisions.md)、[统一目录](architecture/tool-directory.md)、[外部传输](architecture/tool-transport.md)与[工具明细](architecture/tool-desk.md)。[运行时验证](architecture/tool-runtime.md)记录同一目标下的不同观察、员工授权与回执恢复。见[使用说明](M83.md)。

## M82 员工自主通信与协商

[模块设计](../specs/082-m82/plan.md)串起[同事发现](architecture/invitation-discovery.md)、[邀请协议](architecture/invitation-protocol.md)、[单步决策](architecture/invitation-planner.md)、[恢复校验](architecture/invitation-journal.md)与[后台展示](architecture/invitation-desk.md)。[运行时复验](architecture/invitation-runtime.md)记录同一员工收到两个项目邀请时的会话与预算边界。见[操作和回退](M82.md)。

## M81 全业务入口自主化

[入口设计](../specs/081-m81/plan.md)统一[本单授权](architecture/entry-consent.md)与[来源查询](architecture/entry-query.md)。业务写回按[私聊和返工](architecture/entry-private.md)、[群聊和会议](architecture/entry-chat.md)、[团队和计划](architecture/entry-team.md)分别复核。[周期授权](architecture/entry-schedule.md)独立管理剩余次数、时效和回执。见[操作和回退](M81.md)。

## M80 统一员工运行时

[模块设计](../specs/080-m80/plan.md)说明工作命令、决策位和回执的边界。按调用顺序查看[页面协商](architecture/runtime-client.md)、[值班与团队](architecture/runtime-duty.md)、[自主单与工具](architecture/runtime-harness.md)。[配置和回退](M80.md)可按入口切换，员工会话和账本保持不变。

## M79.5 存储与运行

[启动阶段](../backend/src/bootstrap/services.ts)选择数据库。[双库设计](../specs/079-m79.5/plan.md)记录工作线程、原子导入、资源上限和失联处理。详细设计按[员工](architecture/employee-postgres.md)、[值班](architecture/duty-postgres.md)、[组织](architecture/organization-postgres.md)、[临时资源](architecture/resource-ports.md)和[浏览器](architecture/browser-storage.md)分开维护。

## 这次改动从哪里看

1. [员工会话与实测](architecture/unified-sessions.md)串起员工身份、跨入口排队、用量、迁移和恢复。
2. [会话界面](architecture/session-ui.md)与[离线存档](architecture/local-sessions.md)说明用户如何核对编号、授权偏好和检查脚本发言。
3. [值班队列](architecture/duty-concurrency.md)与[账本同步](architecture/ledger-performance.md)说明并行上限、交接、预算与变更范围。
4. [请求与响应上限](architecture/service-resources.md)和[文件与组织库](architecture/storage-performance.md)记录字节预算、连接释放、索引、外键及去重策略。
5. [主管与成员分工](architecture/mission-turns.md)、[容量与旧单迁移](architecture/session-capacity.md)、[封面导出](architecture/cover-export.md)对应[0.75 复验](acceptance/session-075.md)。
6. [历史回执接口](architecture/ledger-history.md)、[简报翻页](architecture/ledger-history-ui.md)和[持续运行检查](architecture/session-soak.md)对应[0.76 复验](acceptance/iteration-076.md)。参与维护前先读[全局开发规范](../agent.md)。
7. [多人复核界面](architecture/parallel-desk.md)、[模型与演练](architecture/parallel-planner.md)、[通信与恢复](architecture/parallel-messages.md)对应 [M73 设计](../specs/073-m73/plan.md) 和 [0.77 复验](acceptance/M73-M73.md)。
8. [分工协议](architecture/negotiation-protocol.md)、[协商决策](architecture/negotiation-planner.md)和[版本展示](architecture/negotiation-desk.md)对应 [M74 设计](../specs/074-m74/plan.md) 和 [0.78 复验](acceptance/M74-M74.md)。
9. [M75 设计](../specs/075-m75/plan.md)串起[经验界面](architecture/experience-desk.md)、[经验工具](architecture/experience-tools.md)、[独立存储](architecture/experience-store.md)和[复验记录](acceptance/M75-M75.md)。
10. [跨入口核查](architecture/autonomy-review.md)记录各模式的授权与状态差异。升级框架时查看[模型与工具边界](architecture/decision-adapters.md)、[Pi 兼容驱动](architecture/pi-boundary.md)与[工具响应回收](architecture/tool-stream-cleanup.md)。
11. [M76 设计](../specs/076-m76/plan.md)串起[值班查询](architecture/work-status-duty.md)、[自主单摘要](architecture/work-status-harness.md)、[工作状态页](architecture/work-status-desk.md)、[授权转派](architecture/work-transfer.md)和[决策循环](architecture/work-loop.md)。参见[0.80 复验](acceptance/M76-M76.md)。
12. [M77 设计](../specs/077-m77/plan.md)说明补料准入、同一会话下的新单、关联校验与历史状态。操作见[补充资料并续办](M77.md)。
13. [M78 设计](../specs/078-m78/plan.md)串起[验收与返工界面](architecture/delivery-review-desk.md)、[旧稿工具](architecture/rework-tools.md)和[跨入口状态](architecture/work-status-harness.md)。
14. [M79 设计](../specs/079-m79/plan.md)说明[员工记忆管理](architecture/memory-desk.md)、[派工目录选择](architecture/memory-choice.md)、[模型读取](architecture/memory-tools.md)和[持久化](architecture/memory-store.md)。

## 先找到要改的代码

| 要改什么 | 首先查看 | 再核对 |
| --- | --- | --- |
| 页面、路由和公司切换 | [界面与应用控制](architecture/frontend-shell.md) | [九个前端业务域](../frontend/modules)、[工作台注册](../frontend/app/workbench/registry.ts) |
| 页面凭据、网络超时或旧请求 | [前端传输](architecture/transport.md) | [请求路径](../shared/contracts/api.ts)、[端口桥接](../frontend/host/bridge.mjs) |
| 服务路由、授权和模型调用 | [网关设计](architecture/gateway.md) | [路由表](../backend/src/http/routes.ts)、[供应商](../backend/src/providers) |
| 员工如何选工具、协作及重启 | [员工运行时](architecture/employees.md) | [执行与回执](../backend/src/modules/employees/application)、[值班账本](../backend/src/modules/workforce/persistence/ledger.ts) |
| 公司状态、任务交接和历史存档 | [共享业务规则](architecture/domain.md) | [公司快照](../shared/domain/office/snapshot.ts)、[工作单](../shared/application) |
| 跨设备、组织和支付 | [组织与计费](architecture/organization.md) | [应用服务](../backend/src/modules/organization/application)、[持久化](../backend/src/modules/organization/persistence) |

## ADR 004 · 分开运行，保持浏览器同源与旧存档

旧版在后端启动时加载 HTML。现在独立 API 进程可以在没有前端文件时启动，根路径只返回经过筛选的会话字段。网页宿主把会话注入编译好的页面，浏览器从同一地址访问网页与业务接口。这样保留 4399 上的本机浏览器存档，且无需开放跨域读取。代价是多一个网页进程，后端重启后需要刷新页面换取新凭据。

```mermaid
flowchart TD
  A["浏览器与本地存档"] --> B["网页宿主 4399"]
  B -->|读取页面| H["Consors.html"]
  B -->|同源业务请求| G["本机 API 4398"]
  G --> R["路由与访问校验"]
  R --> E["员工运行时"]
  R --> O["组织与同步"]
  R --> D["值班与预算"]
  E --> T["工具与模型适配器"]
  E --> D
  O --> S["站点账本"]
  D --> L["任务账本"]
```

网页宿主固定使用 127.0.0.1，验证 Host、Origin、请求方法和允许的路径。工作节点和支付回调没有网页代理入口。后端仍校验页面令牌、授权、大小和业务操作。两个本机端口均不可直接暴露到公网。API 停机时页面返回 503，已有请求结果不明时先查记录，不自动重发。

| 模式 | 启动方式 | 资源与权限 |
| --- | --- | --- |
| 双进程 | `make dev` 或 `node scripts/develop.mjs` | API 就绪后才启动网页进程。只传两个端口给网页进程。任一进程退出时关闭另一个 |
| 分开启动 | `make backend` 与 `make frontend` | 两份独立运行包可分别解压。先启后端，再启前端。通过环境变量向两个终端传递相同端口设置 |
| 组合 | `make start` 或 `node backend/dist/start.js` | 一个进程承载 HTML 和本机服务，原有端口和数据位置不变 |
| 工具版 | `make tools` 或 `node backend/dist/start.js --tools` | 在本机服务上启用工具，仍需独立授权 |
| 独立同步站 | `make cloud` 或 `node backend/dist/start.js --cloud` | 单独部署和认证，拒绝本机模型、值班和工具请求 |
| 离线 | 直接打开 Consors.html | 不需要 Node 服务，不能执行联网操作 |

源码在仓库根目录按锁文件安装依赖，然后运行 npm run build。分别构建可执行 npm run build:frontend、npm run build:backend。npm run build:verification 生成本机演练代码。默认使用 Node.js 22.13 或更新版本。端口由 CONSORS_PORT 和 CONSORS_API_PORT 指定。独立网页进程不解析后端的 .env.local，统一启动命令只把解析后的端口传给它。

### 0.80.1 启动与交付约定

[Makefile](../Makefile) 在四个包中使用同一份内容。独立包根据实际存在的入口显示 `frontend` 或 `backend`，完整包增加组合启动与七项独立验收，源码包再增加构建、单模块回归、静态检查和打包。默认只打印帮助。运行入口直接执行 Node，保持原工作目录、参数和退出行为。无需 Make 时在分包根目录执行 `node frontend/start.mjs` 或 `node backend/dist/start.js --api-only`。

[打包清单](../scripts/release-inputs.mjs)和[分包验证](../tests/split.test.mjs)共用网页文件和服务端契约，避免新增契约后测试漏拷。单模块回归使用[现有参数校验](../scripts/test-module.mjs)，禁止在一次调用里组合多个回归或验收目标。[入口验证](../tests/project-conventions.test.mjs)检查帮助、命令映射及参数传递。此变更不涉及存档、接口、数据库迁移或新依赖。回退启动方式可直接运行对应的 Node 命令，或切回 0.80.0 的整套启动文件。

2026-12-19 在 macOS、GNU Make 3.81、Node.js 23.8.0 上分模块复验。使用 `make test FILE=tests/文件名.test.mjs`，按表中条件单独执行。未运行全量回归。启动指令采用预演检查，前后端进程另用临时目录和隔离端口验证。原独立运行测试漏拷员工经验与工作状态契约，复现缺少模块后修复，并复测独立进程恢复。

| 文件名 | 选择条件 | 覆盖 | 通过 |
| --- | --- | --- | --- |
| project-conventions | 文件内全部 | 入口映射、参数、帮助、回归约束和链接 | 4 |
| split | 文件内全部 | 独立运行、端口、停止与恢复 | 2 |
| release-inputs | 文件内全部 | 隔离配置、链接与敏感信息 | 3 |
| m62 | `PATTERN='runtime-only build\|local service\|version mismatch'` | 桌面启动与服务边界 | 3 |
| harness | `PATTERN='单文件入口'` | 未连接时的页面提示 | 1 |
| market | `PATTERN='^市集 · 离线制作'` | 离线状态和验收入口 | 1 |

## ADR 005 · 业务分层与状态归属

前端按 [app、modules、infrastructure](../frontend/README.md) 组织。后端按 [bootstrap、http、application、modules、providers](../backend/README.md) 组织。公共代码放入 [contracts、domain、application](../shared/README.md)。里程碑号保留在产品索引和测试中，源码使用业务名称。跨模块变更先查 [代码依赖表](architecture/modules.md)，静态引用与运行时调用需要结合说明查看。事件、数据库和依赖注入形成的关联不能靠 import 图完整推断。

| 数据 | 写入责任 | 跨模块约束 |
| --- | --- | --- |
| 公司、布局和项目正文 | 浏览器存档与公司命令 | 提交成功再跳页，跨公司回调失效。旧版恢复追加新版本 |
| 自主工作单与员工会话 | SQLite harness.sqlite 或 PG consors_employees | 同客户端、公司和员工复用会话，模型决策互斥。异步结果核对任务、尝试号、调用和权限 |
| 值班任务和额度 | SQLite duty.sqlite 或 PG consors_duty | 模型请求先占额度，无法核实的账单保留待确认状态。员工和旧值班路径共用账本 |
| 组织、协作和计费 | SQLite cloud.sqlite、hosted.sqlite 或 PG consors_cloud、consors_hosted | 组织角色、任务租约和支付事件去重。跨进程还依赖持久化事件标识和支付端幂等键 |
| 工具、原文和外部凭据 | 执行端和单次授权 | 目录只列当前允许的能力，外发前再次核对。页面不接收供应商密钥 |

## 变更与回退

1. 在模块总表查看 spec、plan 与 tasks。调整代码前运行 npm run impact -- shared/domain/office/model.ts 等命令定位引用它的设计和测试。
2. 更新对应设计、测试与证据，执行 npm run specs:sync 和 npm run architecture。npm run check 核对类型、依赖、设计索引和代码依赖表。[项目 Agent 规范](../agent.md)要求一次仅回归一个受影响模块，明确列出测试文件。
3. 恢复旧版前关闭进程，保留已停止服务的 .consors 数据目录和离线公司导出。换用原程序与同一时点备份。搬动独立后端运行包会改变默认数据目录，勿将空目录视作原账本被删除。
4. 0.74.0 启动时迁移旧员工会话，工作区首次访问时迁移文件。旧程序不能直接写入已升级的库。历史任务原文继续按任务授权范围保存。
5. 0.75.0 启动时将已清除工作单的编号迁入独立表。[迁移说明](architecture/session-capacity.md)列出事务范围及回退步骤。升级前停服并保留完整数据目录与浏览器存档，回退时恢复与程序匹配的备份。
