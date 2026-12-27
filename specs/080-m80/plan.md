# M80 统一 Agent Runtime

[使用与切换](../../docs/M80.md) · [本机验证与未覆盖场景](../../docs/acceptance/M80-M80.md)

## 职责与边界

员工根据目标、最新观察和获准的工具选择下一步。平台负责调度、授权、预算、登记、回执核对与恢复。每次只允许同一员工做一个决策，等待同事、工具或人工确认时可以接别的工作。私聊、会议、返工及团队原有规则保留，M81 再将各入口逐个接到自主循环。离线脚本不会自动获得模型权限。
[值班入口](../../backend/src/modules/workforce/index.ts)注入运行内核、预算账本和模型。[值班控制器](../../backend/src/modules/workforce/application/controller.ts)分发命令，[服务](../../backend/src/modules/workforce/application/duty-service.ts)协调队列、恢复和用量登记。

## 入口与依赖

- [前端传输](../../frontend/infrastructure/transport/http.ts)根据[页面会话](../../shared/contracts/session.ts)选定一个接口。[员工请求](../../frontend/infrastructure/transport/employees.ts)、[历史](../../frontend/infrastructure/transport/dutyHistory.ts)和[模型验收](../../frontend/infrastructure/transport/models.ts)保留原授权与读写范围。详见[网页适配](../../docs/architecture/runtime-client.md)。
- [启动](../../backend/src/bootstrap/services.ts)读取分批开关。[HTTP 路由](../../backend/src/http/routes.ts)和[请求处理](../../backend/src/http/handler.ts)先校验来源、身份与字节限制。[应用装配](../../backend/src/application/command-handlers.ts)使用[命令分派](../../backend/src/modules/runtime/commands.ts)选择唯一业务处理器。旧路径继续调用同一处理器。代码执行接口 `/api/runtime` 保持独立。
- [办公服务](../../backend/src/bootstrap/wiring.ts)将同一个[内核](../../backend/src/modules/runtime/kernel.ts)和[员工排队服务](../../backend/src/modules/employees/application/sessions.ts)交给[值班](../../backend/src/modules/workforce/application/duty.ts)、[团队](../../backend/src/modules/workforce/application/teams.ts)及[自主工作单](../../backend/src/modules/employees/runtime.ts)。SQLite 在本机执行，PostgreSQL 在办公工作线程执行，每个存储域由一个服务持有。

## 独立前端页面刷新（0.100.1）

页面变更后，用户应能在原地址刷新，继续使用同一个 API 进程。由[模板加载器](../../frontend/host/page.mjs)按首页请求检测变更。读到未完成的构建时保留上一版。缓存不含会话，代理仍逐次校验并注入当前凭据。无需迁移数据或重放员工命令。此机制仅用于独立网页的构建产物，服务程序的变更仍需重启。[加载边界](../../docs/architecture/runtime-client.md) · [验收记录](../../docs/acceptance/office-refresh.md)

## 数据与接口

[工作协议](../../shared/contracts/agent-runtime.ts)的 v1 合约分为页面部分与平台内部部分。页面不能自行声明内部审批结果或领取执行位置。

| 环节 | 字段与规则 |
| --- | --- |
| 页面命令 | `POST /api/agent-runtime`，仅接受 `{version:1, source, command}`。`source` 为 `duty` 或 `harness`，原命令含客户端、公司和对应的 `action` 或 `op`。具体参数继续由各模块校验 |
| 页面回执 | `{version:1, source, action, receipt}`。只包装原业务响应，失败保持原 HTTP 语义和短错误消息。页面校验版本、入口和动作，工作编号及增量版本继续由业务层检查 |
| 状态查询 | `harness` 下的 `workStatus` 汇总两个来源。按员工过滤，默认 20 条、最多 50 条，支持 `ifRevision` 和 `cursor`。仅返回摘要、版本与分页信息，旧版游标失效时重新读取第一页。见[查询实现](../../backend/src/modules/employees/application/work-status.ts) |
| 内部动作和观察 | 平台绑定版本、来源、空间、员工、工作编号、动作类型、调用编号和工作修订。观察中的授权、审批、预算必须均为真且修订匹配。模型和工具不能写入这些事实 |
| 内部回执 | 按版本、来源、空间、员工、工作编号、调用编号和修订逐项比对，一次登记只能接受一个匹配结果。持久化的调用和回执记录负责跨进程重放保护 |

会话键仍为客户端与公司摘要加员工编号。值班 `runs`、`team_runs` 按 `(space,id)` 主键读取，新单复用私有 `binding` 文本列保存路由和规范化授权票据的摘要。新普通单与团队单禁止跨表重号，以免同一确认操作影响两份交付。无需新增表、外键、文件或迁移。未携带新摘要的历史单尽量核对原授权，已清理正文的旧终态仅保留原结果。工作状态沿用[值班索引](../../docs/architecture/duty-postgres.md)和[员工投影](../../docs/architecture/employee-postgres.md)。两个存储域没有跨库事务，故障时需结合工作回执和费用账本核对。

## 关键流程与设计取舍

1. 平台先按原编号查重。员工出队后重读任务、授权和预算。值班在递增会话前执行检查，自主单在本轮消费额度时推进同一会话。排队上限为全局 256、每人 32，默认至多 8 人占用决策位。各入口原有更小的调度池继续生效。
2. [值班调用](../../backend/src/modules/workforce/application/runtime.ts)复核预留金额与路由。[自主调度](../../backend/src/modules/employees/application/scheduler.ts)从本轮状态生成获准工具目录。[调用登记](../../backend/src/modules/employees/application/calls.ts)同步检查并写入待处理记录。[模型适配器](../../backend/src/modules/employees/adapters/models.ts)在实际传输前再次检查并登记账本。已发送的费用即使正文失效也要核对。团队内部协作在临时副本准备，与父单变更一并写入。
3. 等待同事、工具或审批时释放员工位置。回执需与待处理动作匹配，迟到或失效的正文不能写入交付。模型在下一轮根据新的观察做选择。沿用[循环退出规则](../../docs/architecture/work-loop.md)、MCP 单次签名和记忆目录授权。内核不保留跨轮次对象表。
4. 新协议请求上限为 1 MiB 加 128 字节，内层值班命令至多 160000 字节，自主命令至多 1 MiB。历史翻页、单票、增量和条件读取保留。首次同步和无法补齐增量时仍需完整值班账本。长历史响应和模型等待的资源边界见[值班设计](../../docs/architecture/runtime-duty.md)和[自主单设计](../../docs/architecture/runtime-harness.md)。

## 异常与验证

[恢复逻辑](../../backend/src/modules/employees/application/recovery.ts)保留已结算记录。可能已发送的模型或外部工具请求转待核对，未发送且允许续办的工作才重新排队。审批中和预算暂停的任务保留等待。撤权取消在途执行，接口切换不会代替人工授权。优先按入口回退传输协议。服务版本降级前须处理在途请求并停服备份。

- A116 通过[网关](../../tests/runtime-gateway.test.mjs)、[网页](../../tests/runtime-client.test.mjs)、[独立部署](../../tests/split.test.mjs)和[员工工作台](../../tests/harness.test.mjs)核对协商、状态、旧入口与错误。
- A117 通过[内核](../../tests/runtime-kernel.test.mjs)、[值班](../../tests/runtime-duty.test.mjs)、[自主单](../../tests/runtime-harness.test.mjs)、[同人串行](../../tests/unified-sessions.test.mjs)核对撤权、审批、变更和并行。
- A118 通过[跨入口验证](../../tests/runtime-parity.test.mjs)、[恢复](../../tests/m72.test.mjs)、[账本](../../tests/ledger-performance.test.mjs)及[数据库](../../tests/postgres.test.mjs)核对重放、费用、重启与未决结果。

## TypeScript 迁移

RuntimeController 复用 duty 和 harness 的应用服务。RuntimeKernel 依赖会话端口，按当前观察同步校验后登记动作。旧导入路径由[兼容构建](../../scripts/backend-types.mjs)生成，未变更 v1 或重启语义。见[进程内验证](../../tests/backend-types.test.mjs)和[工程验收](../../docs/acceptance/backend-typescript.md)。

## 本机复验

按入口与会话核对持久化的在途工作，检查未决状态和单次用量，真实外部故障需单独验证。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 跨模块共用的标识与规则

员工、值班和周期计划各自持久化同一批标识，原先每处手写一份算法。现统一如下，算法与输出逐字节不变，已存的会话、账本和周期授权无需迁移：

- 工作空间键（客户端 + 公司）原有 6 处，路由指纹（地址、远端模型、凭据、单价、协议）原有 2 处，现由[运行时标识](../../backend/src/modules/runtime/bindings.ts)提供。桌面备份清点工作空间时也调用同一函数。
- 整棵工作树最多 24 轮决策的上限原有 5 处公式，现由[工作单契约](../../shared/contracts/work-order.ts)的 `maxWorkTurns` 和员工领域的 `treeTurnLimit`、`treeAttempts` 提供，公司助手的组队上限也读取同一常量。
- 「可自主接单」原在前后端内联 7 处，规则是有模型且开启自主开关，未单独设置时沿用写稿权限。现由工作单契约的 `acceptsAutonomousWork` 和 `autonomousSwitch` 提供，模型聊天开关沿用同样写法的 `chatSwitch`。员工领域因分层不能引用生成的执行包类型，仍保留一份配置类型，[装配入口](../../backend/src/modules/employees/runtime.ts)用编译期断言保证两份一致。
- 直连生成和员工决策检查模型输出是否含服务凭据，原先口径不同（一处要求密钥不少于 6 位才按包含判定，另一处只要包含）。现统一用[模型协议契约](../../shared/contracts/model-protocols.ts)的 `revealsCredential`，短于 6 位的密钥只按完全相同判定。

复验：`work-loop`、`experience-tools`、`experience-runtime`、`entry-goals`、`company-capabilities`、`company-team`、`desktop-workspace`、`entry-schedule`、`runtime-duty`、`unified-sessions`、`work-status-duty`、`m68`、`invitation-protocol`、`model-provider`、`model-protocols`、`entry-chat`、`entry-mode`、`loop-parity`、`transport-layers` 各自单独运行。

## 员工电脑协议 · A116

[运行时契约](../../shared/contracts/agent-runtime.ts) 为员工入口新增只读命令 `deskScreens`。旧命令入口与 v1 共用校验和处理函数。请求带 1 至 64 个不重复员工编号及可选 `ifRevision`。响应包含版本 1、修订值和[工位行](../../shared/contracts/work-status.ts)数组，未变化时只附 `unchanged` 标记。网页核对人员范围、版本、字段上限和行唯一性后显示。旧服务不识别命令时提示仅显示本地记录，无额外写入、权限或迁移。见[巡视验收](../../docs/acceptance/office-patrol.md)。

### 读取工位历史

`deskScreens` 新增可选的 `historyOwner`，只能指定本次员工集合中的一人。修订值包括查询范围和这一选择。省略字段时沿用旧的数量与字数上限。展开时仅允许所选员工最多 12 个不同根单的正文，每人仍最多一条当前状态。两端均校验编号、数量和长度。新网页连接旧服务时展开查询可能被拒绝，保留本地成果并允许重试。配套更新或回退网页与服务即可，无数据迁移。
