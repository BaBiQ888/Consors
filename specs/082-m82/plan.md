# M82 员工自主通信与协商

> 0.94.0 更新。[M89](../../docs/M89.md) 新增接单后提出异议、按分项说明取舍与改派。

[授权和使用](../../docs/M82.md) · [复验记录](../../docs/acceptance/M82-M82.md)

## 职责与边界

模型自主选择发现、邀请、接受、拒绝、建议、查证、改派、求助或交付。平台根据本轮身份、授权、祖先链、可用工具和剩余额度判断动作能否执行。每名员工沿用同一长期会话。不同员工可以同时响应，同一员工收到多份邀请时使用原决策队列。M70 消息、M73 并行复核和 M74 直接分工保留独立工具与原授权。没有新建第三方通信、跨公司通讯录或后台常驻员工进程。

## 入口与依赖

- [服务装配](../../backend/src/modules/employees/runtime.ts)把[同事发现](../../backend/src/modules/employees/application/team-discovery.ts)和[邀请协议](../../backend/src/modules/employees/application/invitations.ts)接入原工具目录。复用[消息链](../../backend/src/modules/employees/application/messages.ts)和[稳定子单号](../../backend/src/modules/employees/application/message-links.ts)。参见[发现范围](../../docs/architecture/invitation-discovery.md)和[协议字段](../../docs/architecture/invitation-protocol.md)。
- [规划器](../../backend/src/modules/employees/application/planner.ts)根据[工作状态](../../backend/src/modules/employees/application/loop-state.ts)构造单步输入。[工具契约](../../backend/src/modules/employees/domain/decision.ts)区分受邀回应与正常工作。[模型适配器](../../backend/src/modules/employees/adapters/models.ts)仍在发送前核验实际费用与授权。参见[模型输入与退出条件](../../docs/architecture/invitation-planner.md)。
- [调度器](../../backend/src/modules/employees/application/scheduler.ts)管理执行位、回执和[回应期限](../../backend/src/modules/employees/application/invitation-deadlines.ts)。[持久化校验](../../backend/src/modules/employees/application/recovery.ts)使用[邀请日志](../../backend/src/modules/employees/application/invitation-journal.ts)核对双向引用。参见[恢复设计](../../docs/architecture/invitation-journal.md)及[运行时对照](../../docs/architecture/invitation-runtime.md)。
- [原入口授权](../../frontend/modules/employees/views/EntryConsent.tsx)说明邀请与直接委派的材料范围。[来源查询](../../backend/src/modules/employees/application/entry.ts)、[客户端](../../frontend/modules/employees/hooks/entryClient.ts)和[原入口](../../frontend/modules/employees/views/EntryWork.tsx)仅附加当前邀请计数。[后台](../../frontend/modules/employees/views/HarnessDesk.tsx)依[按版本整理的事件](../../frontend/modules/employees/hooks/invitations.ts)展示[协商记录](../../frontend/modules/employees/views/InvitationProgress.tsx)。见[状态与历史](../../docs/architecture/invitation-desk.md)。

## 数据与接口

| 动作 | 范围与回执 |
| --- | --- |
| `inspect_team({})` | 本单最多八位获准员工。只返回编号、姓名、岗位、有限能力名、可联系标志和本单工作数。不给模型其他客户或项目的任务、正文和个人配置 |
| `invite_work({base,reason,requests})` | 每个发起任务独立维护版本。每项有 `part`、`to` 和 `text`。首次基于第 0 版，收齐后最多调整到第 3 版。按员工和相同要求合并重复工作，保留不同员工的独立复核 |
| `respond_invite({version,decision,text})` | 仅回应本人的当前邀请。选择 `accept`、`decline` 或 `counter`，可用 `help` 说明阻塞。`expired` 只能由平台生成。接受与交付分属不同回合 |
| `entry` | 可选 `invitations` 只带待回应、已接手、完成、拒绝、另案、超时与受阻数。未转交、已替换的分支及后代不计入当前进度。历史用量仍计入整单 |

沿用根单、父任务、调用编号、员工、分项和版本关联 `invitation`、`sent`、`received`、`answer`、`reply`。邀请与回信在员工空间快照内原子更新。SQLite 与 PostgreSQL 继续用 `m72_state(scope)` 和 `employee_work_status(space,id)` 及原有根单自引用、排序与按员工查询的索引。回复决定通过分项的 `delivery` 投影，不改变主单验收字段的含义。未转交的决定不进入[统一状态](../../backend/src/modules/employees/adapters/work-status.ts)。[状态说明](../../backend/src/modules/employees/domain/work-status.ts)将拒绝、另案和超时显示为已回报的历史事项。旧分支保留历史，重复长原文经[同根引用](../../backend/src/modules/employees/adapters/review-sources.ts)去重。没有新表、文件或外部依赖。

## 关键流程与设计取舍

1. 发起时同时检查本人和收件人是否获准。每批一至四位不同同事，累计最多四个分项，协作链深度最多四层。发起前为每个新收件人估算至少两轮，并考虑等待中的上级、其他未完成分项及汇总。每次发送仍按根单核算原项目、会议与公司额度。新增额度由用户决定。
2. 接受前只向模型提供本条邀请、员工姓名和岗位、本项状态与回应选项。隐藏源材料、记忆目录、经验和执行工具，拦截直接交稿。接受后才读取本项授权工具。旧分项的结果和其他分支的原文不能混入新回信。序列化观察历史限 32,000 个 UTF-16 码元。
3. 一批请求要全部通过检查才投递。每个有效回复只接收一次，最后一条才唤醒发起人。拒绝、另案、超时都不能作为完成。发起人可调整未解决项、补查或求助。新的邀请不能覆盖已完成项。当前分项仍有问题时拦截强行交稿。
4. 回应期限取服务端送达时间加 120 秒。按空间只保留一个最近到期的定时器，计时器不持有工作快照。截止后移除排队中的相应任务，发包前和返回时再次检查。已接受者沿用原工作时限。模型调用超时 90 秒，已发未知优先核账。关停清理定时器和排队监听，重启从持久记录恢复。
5. 复用原入口条件查询，无新轮询或完整任务树回传。版本变化时仍需读取公司有界快照，工作卡每次最多八单，按单过滤至多 24 个任务。员工后台首次打开或工作变化时仍有整板读取。投影按已提交的任务更新。生产负载、长期内存和多进程恢复需要独立复测。

## 异常与验证

撤权先停止受影响工作。已发送的请求失去授权时，费用和待核对信息保留，拒绝迟到正文。停机错过的邀请不能重发。旧程序降级须恢复匹配的备份，先处理所有未决费用。验证均按模块串行执行。

- A122 使用[同事发现](../../tests/invitation-discovery.test.mjs)、[模型输入](../../tests/invitation-planner.test.mjs)和[团队入口](../../tests/entry-team.test.mjs)核对观察和授权隔离。
- A123 使用[协议](../../tests/invitation-protocol.test.mjs)、[运行时](../../tests/invitation-runtime.test.mjs)、[循环](../../tests/work-loop.test.mjs)与[旧分工](../../tests/negotiation-runtime.test.mjs)验证并发、去重、改派、拒绝与终止。
- A124 使用[时限](../../tests/invitation-deadlines.test.mjs)、[恢复](../../tests/invitation-journal.test.mjs)、[工作台](../../tests/invitation-desk.test.mjs)、[来源回执](../../tests/entry-client.test.mjs)及[数据库](../../tests/postgres.test.mjs)核对恢复与跨入口进度。

## 本机复验

邀请已发、同事决策中断后，父单保持等待，已有子单标为未决。恢复不增派同事。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 分工与邀请共用链接核对

分工 `plan_work`（M74）和邀请 `invite_work` 各有一套版本化批次日志，启动恢复和每次提交都会重建根单与子单之间的双向链接。两边原先各写一遍"逐条核对发出与回信、消费已匹配的子单、记录被替换的分项、检查停止后未回信的子单"，以及分项名、正文和回信结果的格式校验。现在这些由[批次日志公共规则](../../backend/src/modules/employees/application/batch-journal.ts)提供，两种协议只各自传入子单比对方式；邀请另外核对接受、拒绝、异议的决定和时间先后。各自的状态机（版本推进、改派、异议处理）没有合并，判定条件逐条保持原样，已存快照的恢复结果不变。复验：`invitation-journal`、`invitation-protocol`、`negotiation-protocol`、`negotiation-runtime`、`negotiation-planner`、`dissent-protocol`、`dissent-runtime`、`invitation-runtime`、`invitation-discovery`、`invitation-desk`、`invitation-planner`、`negotiation-desk`、`dissent-desk`、`dissent-planner`、`entry-team`、`employee-postgres`、`work-payloads`、`wake-replay`、`parallel-messages` 各自单独运行。
