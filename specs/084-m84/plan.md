# M84 事件驱动与自主唤醒

[需求](spec.md) · [操作与回退](../../docs/M84.md) · [验收](../../docs/acceptance/M84-M84.md)

## 职责与边界

工作单持有等待条件。平台验证事件归属、版本、时限、授权和预算，负责安全恢复。员工依据新观察选择下一步。不给模型发事件、静默、取消、批准或放宽预算的能力。私聊、团队、项目、会议、群聊等经 M81 授权的工作共用这条路径。普通对话消息和未核对的外部通知不会直接进入工作单。旧值班任务及定时计划沿用原调度器。

## 入口与依赖

- [注册入口](../../backend/src/modules/employees/runtime.ts)通过 M83 目录提供[等待工具](../../backend/src/modules/employees/application/wake-tools.ts)。[模型投影](../../backend/src/modules/employees/application/planner.ts)与[循环状态](../../backend/src/modules/employees/application/loop-state.ts)遵循[观察预算](../../docs/architecture/wake-tools.md)。
- [共享命令](../../shared/contracts/agent-runtime.ts)与旧员工接口进入[工作单命令](../../backend/src/modules/employees/application/commands.ts)。[队列](../../backend/src/modules/employees/application/wake-queue.ts)只接收受控信号。[同事回信](../../backend/src/modules/employees/application/messages.ts)与外部调用沿用已有的关联和审批。
- [调度](../../backend/src/modules/employees/application/scheduler.ts)在[限速与到期判断](../../backend/src/modules/employees/application/wake-clock.ts)后才[选择员工](../../backend/src/modules/employees/domain/turns.ts)。使用 M80 原执行位和[发送前复核](../../backend/src/modules/employees/adapters/models.ts)。
- [看板](../../backend/src/modules/employees/adapters/board.ts)服务于[工作台](../../frontend/modules/employees/views/HarnessDesk.tsx)、[人工控制](../../frontend/modules/employees/views/WakeControl.tsx)与[短回执核对](../../frontend/modules/employees/hooks/harnessClient.ts)。[状态投影](../../backend/src/modules/employees/adapters/work-status.ts)使用[有限状态码](../../backend/src/modules/employees/domain/work-status.ts)。[来源摘要](../../backend/src/modules/employees/application/entry.ts)经过[分支筛选](../../backend/src/modules/employees/application/team-discovery.ts)和[客户端校验](../../frontend/modules/employees/hooks/entryClient.ts)交给[原入口](../../frontend/modules/employees/views/EntryWork.tsx)。

## 数据与接口

| 来源 | 提交条件 | 工作状态与模型输入 |
| --- | --- | --- |
| `wait_for_event` | 仅模型模式，能继续一轮，受邀人已接受，无待解决邀请。`reason` 最多 240，`timeoutSeconds` 为 30 至 86400 的整数 | `listening` 释放执行位，补证后 `queued`。领取时投影 `{type:"wake",text}` |
| `reply` | 当批最终回信已核对。部分回信仍为 `waiting` | 父项 `queued`，复用原回复与分项状态 |
| `approval` | MCP 审批和返回匹配，结果确定 | 本项 `queued`，复用原工具观察 |

受本机服务身份和公司隔离的 `op=wake` 使用 `id`、`version`、`revision`、`approved=true` 及 `mode`。`action` 留给值班命令。订阅版本为平台生成的本次调用号，同一任务下一次等待会换号。`evidence` 另需 `eventId` 和 1 至 1200 个 UTF-16 码元的 `text`。其余模式为 `quiet`、`resume`、`cancel`。拒绝额外字段、旧修订和错误订阅。回执只含 `accepted,id,mode,version,revision,duplicate`。成功修订号为请求值加一。相同事件、正文和原修订重投可返回原回执并标记重复，旧订阅不能影响新订阅。每项最多等三次，全树最多 24 轮。

活动任务内的 `wake` 仅保留一条订阅或排队记录。含来源、版本、修订、原因、开始、到期、静默标志和授权摘要。收件后补充时间，人工证据还包含正文、事件号和投递时的修订号。领取时证据移入本项历史，删除活动记录，`lastWake` 仅存来源、领取时间和排队毫秒数。会话的其他轮次不会使本项失效。每次等待的原因仅在有权查看的工作台展示。模型只收到本项已核对的观察。目录、运行记录、摘要和界面不向其他任务自动分发原文。

## 关键流程与设计取舍

1. 订阅和等待工具回执同写。末条回信和父项排队同写，审批的工具结果和排队同写。收件无需新建会话或扣费。沿用[恢复事务](../../backend/src/modules/employees/application/recovery.ts)及[日志约束](../../backend/src/modules/employees/application/wake-journal.ts)。
2. [时钟](../../docs/architecture/wake-clock.md)每空间至多一个 M84 定时器，依据保留记录对同人事件领取间隔限制为 200 毫秒。静默不占用执行位，也不推迟过期。员工空闲后再读版本和权限。抢到执行位才把观察交给当前工作，登记下一次调用后才允许发送。编码期间跨过截止时间也会拦截。限速用于平滑负载，删除旧单可能清掉其冷却依据，去重和预算另行强制执行。
3. 沿用 SQLite 与 PostgreSQL 的 `m72_state(scope)` 主键和单写者事务。每空间最多 32 份保留单、8 份活跃根单，单树受成员与轮次限制。无新增表、附件或无界事件日志。`employee_work_status` 主键为 `(space,id)`，空间外键级联删除，`(space,root)` 延迟外键保障树完整。沿用全空间、员工维度的最近工作索引和根单索引，领取不跨库扫队列。
4. [状态与原入口](../../docs/architecture/wake-status.md)沿用版本与分页。[工作台](../../docs/architecture/wake-desk.md)显式刷新时才需要完整看板，普通轮询可按版本返回未变化或仅会话。每个服务仅缓存上一份证据请求摘要、索引版本和短回执。缓存不保留正文，未命中时仍需读取公司的工作单快照，真实写入仍替换该快照。M85 可依据实测评估拆表。

## 异常与验证

静默、取消、到期和撤权时释放排队句柄。取消按整树停止，已发送但结果不明的模型或 MCP 请求进入人工核对。恢复仅调度仍有效的工作，过期转求助。旧单无订阅字段仍照常运行。旧版不能解释新队列，回退见[兼容与备份](../../docs/M84.md)。

[工具约束](../../tests/wake-tools.test.mjs)、[时钟回收](../../tests/wake-clock.test.mjs)、[重放](../../tests/wake-replay.test.mjs)、[自动事件](../../tests/wake-automatic.test.mjs)、[完整性与风暴](../../tests/wake-integrity.test.mjs)、[状态](../../tests/wake-status.test.mjs)、[控制](../../tests/wake-desk.test.mjs)、[跨协议](../../tests/runtime-parity.test.mjs)和[跨库](../../tests/postgres.test.mjs)分文件复验。生产负载、模型判断质量和服务商账单另测。

## 本机复验

证据已唤醒、下一次决策在途时，接管保留唤醒记录。同号同文去重，异文拒绝。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 截止计时器共用实现

等待唤醒和协作邀请原先各写一份"每个空间一个计时器、最早截止时间变化才重设"的逻辑，只有唤醒一侧会丢弃被替换后仍触发的旧回调，并在关闭后拒绝登记。现两者共用[截止计时器](../../backend/src/modules/employees/application/deadline-timers.ts)，邀请超时也获得这两项保护。各自的延迟上限不变：唤醒最长约 24.8 天，邀请不超过邀请有效期且至少 1 毫秒。复验：`wake-clock`、`invitation-deadlines`、`invitation-planner`、`invitation-desk`、`wake-tools`、`wake-automatic` 各自单独运行。
