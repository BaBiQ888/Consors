# 员工自主执行与跨入口审查

2026-12-20 · 以 0.78.0 主要入口为基线，补记至 0.97.0 · [全局规范](../../agent.md) · [会话边界](unified-sessions.md) · [员工运行时](employees.md)

**同一员工跨入口沿用会话。本机服务现可统一查询已登记工作，旧工作经新授权进入自主循环。** 以下保留各入口原有执行方式。M76 实测范围见[验收记录](../acceptance/M76-M76.md)。未调用真实外部模型。

## 0.97.0 模型连接复核

- **配置由用户控制。** 复核了私聊、模型验收和员工决策。选择协议和地址不会调用模型，业务命令不能夹带连接参数。模型基于工作状态从原有目录选工具，切换服务不新增员工会话。
- **暂停与结算。** 变更连接后旧页面令牌失效，已发送的调用按发出时的报价记录。多个工具调用、拒答和截断不得继续执行。专有缓存参数不能跨协议发送。
- [本机验收](../acceptance/model-connections.md)覆盖模拟回执与回环服务器。真实供应商的模型能力、账单和独立进程热更新不在验证范围。

## M94–M100 集成复核

- 评测只给出候选与依据。模型接收方改变必须重新确认，缓存提示不能跳过员工决策和工具复核。
- 按单核实插件依赖和沙箱开关。浏览器只读受限公开内容，接管或回执不明时停止。外发走平台预览和单次确认。知识检索保留版本引用，每轮重新校验，外部应用默认不可读。
- 交接从原单继续，过期审批不会自动改为最新版本。双应用即使使用同一员工和相同外部单号，也只看自己的状态，继续共用原员工会话。应用授权变更与设备会话撤销分开生效。

详见[各模块证据](../acceptance/README.md)。本机受控结果不代表真实模型、外部网络、账单或原生应用已通过。

## M91–M93 集成复核

[连接](postgres-health.md)按域独占，[队列](session-fairness.md)只分配执行机会，不决定调用哪个工具。领取时重验原单和权限。已经发出的外部动作不能靠排队过期重试。[诊断](runtime-monitor.md)按工作编号关联，无权触发业务或改变回执。原生锁切换和连续七天观测单独复验。

## M89 与 M90 集成复核

[协作](dissent.md)与[检索](memory-recall.md)均使用现有工具调用和员工会话。模型可独立完成，受邀者在接受前不能查看记忆。受控联调核对原始邀请、当前证据、取舍记录及对外摘要，异议不会自动携带私人记忆。测试不证明模型生成文本永远不会转述隐私。详见[协商验收](../acceptance/M89-M89.md)及[记忆验收](../acceptance/M90-M90.md)。

## M88 集成复核

[十种来源与 SDK](loop-parity.md)共用员工长期会话和调度器。自主方式先确认授权，兼容路径保留。来源页不能替员工选择下一步。根单等待时释放执行位，补证必须匹配来源、负责人和等待版本，静默期间只收件。停止和撤权仍由平台执行。[验收记录](../acceptance/M88-M88.md)区分受控联调与外部模型效果。

## M87 集成复核

[受控传输](../../backend/src/modules/evaluation/adapters/controlled.ts)只用于演练，读取实际可见的工具和观察。[员工适配器](../../backend/src/modules/evaluation/adapters/office.ts)复用现有调度、授权及费用控制。评测按事实检查材料、复核和结果，无权替员工选择行动。[本轮验证](../acceptance/M87-M87.md)不改变真实供应商、隐私及旧验收项的证据状态。

## M86 集成复核

[独立示例](../../examples/open-work.mjs)由人确认目标、补料和验收。平台复用现有员工会话、工具目录、决策循环和额度。应用只观察当前单，不能提交模型动作或代批工具。受控模型按日期证据选择交付或求助，撤权后的旧材料不能触发新一轮。[验收记录](../acceptance/M86-M86.md)列出权限隔离、故障与重连证据。

## M85 集成复核

平台在读取长材料和历史时先核对引用，模型只看本单获准的文本。受控员工读原文后请求补证。重启后，确认日期时交稿，未确认时求助，撤权后旧订阅失效。来源页不读取完整工作树，验收和重新执行仍读取权威工作单。见[实现与异常复验](../acceptance/M85-M85.md)。

## M84 集成复核

[等待工具](wake-tools.md)只能提出缺少的证据和时限。界面使用独立的版本化命令补充证据。模型只收到本项观察，不能自行发事件或借此批准调用。同一份开放日任务在日期待核实时再次等待，确认后交付。协作与 MCP 只在收齐回信或得到有效结果时续办。复核了跨入口共用会话、静默排队让出执行位、过期前后及未知费用处理。见[复验与边界](../acceptance/M84-M84.md)。

## M83 集成复核

[工具目录](tool-directory.md)由平台按人、按单、按当前步骤提供。员工可自行选工具、换办法、请同事核对或求助。受邀人应答前只能回应或求助。技能文本不会增加权限。以退款承诺为例，有期限时同事返回依据，缺期限时负责人求助。另核对了旧协作时钟、目录检查期间的撤权、凭据轮换和未确认结果。见[复验与未覆盖范围](../acceptance/M83-M83.md)。

## M82 集成复核

[邀请工具](../../specs/082-m82/plan.md)供模型按需选择。员工能查本单工作摘要，再决定是否邀请。收到邀请时可拒绝、提出替代建议或接受，接受后才获得本项工作工具。负责人可以核实、改派、求助或交付。既有直接委派、复核和固定演练保留原授权方式。已完成分项不允许改写，未结清不能强行交稿。见[抽查与复验](../acceptance/M82-M82.md)。

## M81 集成复核

[原入口派工](../../specs/081-m81/plan.md)从私聊、团队、群聊、会议、项目返工和周期计划提交同一种自主工作单。单次操作、旧协作和离线脚本仍保留，下文对它们的描述只适用于这些兼容路径。新入口不要求先转派，平台控制执行与费用，员工根据资料变化决定下一步。验收后采用仍由用户操作。逐来源证据、项目和会议额度、回执丢失及周期任务抽查见[复验记录](../acceptance/M81-M81.md)。

## M80 集成复核

[运行时](../../specs/080-m80/plan.md)统一工作命令、员工决策位、调用登记和重启分流。模型在自主单中选择下一步。旧团队保留检查点，旧私聊、会议和返工沿用各自操作。直接从这些入口发起完整自主循环属于 M81。抽查记录与未覆盖项见[验收记录](../acceptance/M80-M80.md)。

## 共享范围

[办公服务](../../backend/src/bootstrap/wiring.ts)给值班与自主工作单注入共用的[执行内核](../../backend/src/modules/runtime/kernel.ts)和[调度器](../../backend/src/modules/employees/application/sessions.ts)。按客户端、公司、员工串行决策，其他员工可并行。进程默认最多 8 人执行、256 项等待，每人最多 32 项等待。[会话表](../../backend/src/modules/employees/adapters/sessions.ts)按空间和员工唯一，保留编号、轮次、最近入口及确认偏好。任务材料、发言原文、工具授权和费用各有归属。[会话摘要](../../frontend/modules/employees/views/SessionNotice.tsx)显示会话身份和历史轮次，展开工作状态可按本人查询服务端记录。离线脚本和纯页面计算没有相应回执。

旧入口经[派单](../../frontend/modules/platform/application/dispatch.ts)或[交互式模型请求](../../frontend/modules/platform/application/workspace.ts)提交票据，由[值班服务](../../backend/src/modules/workforce/application/duty.ts)按执行人进入会话。[本地队列](../../frontend/modules/platform/application/localSessions.ts)仅覆盖离线派单路径，离线存档与服务会话隔离。不能据此推断每个前端计算都占用了员工会话。

## 入口核对

| 入口与调用链 | 谁决定下一步、授权到哪里 | 用户能核对的状态 |
| --- | --- | --- |
| [私聊 M2、智能处理 M8](../../frontend/modules/employees/application/tasks.ts) → [票据执行](../../shared/application/execution.ts) → [runPi](../../shared/domain/employees/pi.ts) | 授权本次资料后按本人入队。普通私聊读取资料后生成一次，智能处理可从限定的内置工具中选一次动作。Pi 内部步骤数与模型请求数分开计算。 | [交付面板](../../frontend/modules/employees/views/Delivery.tsx)显示处理步骤、待授权、补料和结果。 |
| [目标派工 M7、主管托管 M11](../../shared/application/runDelegation.ts) → [分项执行](../../shared/domain/employees/runMission.ts) | M7 按既定计划执行。M11 可让主管模型调用一次 `assign_team`，随后本地摘录。各阶段按实际员工排队，主管等待时释放执行位。 | [目标任务](../../frontend/modules/employees/views/Mission.tsx)及值班回执记录分工和产出。 |
| [团队 M13、后台 M29](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) → [团队队列](../../backend/src/modules/workforce/application/teams.ts) → [协作流程](../../shared/domain/collaboration/teamwork.ts) | 后台模型请求逐人入会话。模型可拆分、指定依赖、按授权读原文或调用本地技能，主管最多两轮复核。流程限定了可选动作，未接通自主单的 MCP 审批。 | 面板显示阶段、请求数、已缓存步骤及预算暂停。中断后核对再继续。 |
| [项目群聊 M3](../../frontend/modules/collaboration/views/Meeting.tsx) → [TeamQueue.ask](../../frontend/modules/collaboration/application/team.ts) | 单次授权真实发言人回复。点名全体时由负责人回答。群内其他员工不会自动接单。 | 群聊显示准备发言、模型和用量，发言人可查会话。 |
| [智能会议 M16](../../frontend/modules/collaboration/views/MeetingsPanel.tsx) → [会议轮次](../../shared/domain/collaboration/meetings.ts) → 交互式模型请求 | 模型发言按本人提交 `reply`。连续发言由会议规则推进，逐轮写回。没有开放选工具、改派或 MCP 的权限。 | 显示发言、议题、剩余额度，允许暂停和插话。 |
| [项目成稿 M3](../../frontend/modules/collaboration/application/team.ts) 与 [返工 M4](../../frontend/modules/projects/application/revisions.ts) → 票据执行 | 成稿保存正文后交给设计师，封面可单独重试。返工按指定版本和批注交给原编辑，模型修改另行确认。 | [返工表单](../../frontend/modules/projects/views/RevisionForm.tsx)和项目记录保留批注、待处理尝试及版本。 |
| [交付项目 M64](../../frontend/modules/projects/application/execution.ts) | 按已排好的依赖执行，批次内同人串行。模型分项通过交互式请求入会话，本地摘录由页面或 Worker 计算。 | [执行面板](../../frontend/modules/projects/views/ExecutionPanel.tsx)按分项展示执行、失败和重试。 |
| [本地规划 M43](../../frontend/modules/employees/application/planning.ts) | M43 按审核后的步骤计算。原 M48 页面内模型决策已于 0.100 退役，同类工作改由自主工作单承担，核算用 `sum_lines`。 | M43 可以暂停并按原计划续办。 |
| [周期任务与巡检](../../backend/src/modules/workforce/application/schedule.ts) | 定时或手动触发本地 `extract` 票据，按员工入队。日历触发与异常摘要均由规则决定。 | [调度面板](../../frontend/modules/employees/views/SchedulingPanel.tsx)及值班回执展示计划和执行结果。 |
| [自主工作单 M68–M76](../../frontend/modules/employees/views/HarnessDesk.tsx) → [运行时](../../backend/src/modules/employees/runtime.ts) → [决策调度](../../backend/src/modules/employees/application/scheduler.ts) | 单人和多人共用有界循环。模型根据本单观察选动作，[工具](../../backend/src/modules/employees/application/tools.ts)按授权提供插件、技能说明和 MCP，[协作](../../backend/src/modules/employees/application/messages.ts)按成员开放。MCP 逐次确认。[个人经验](experience-tools.md)须用户确认并按人授权，是否读取由员工决定。根单与子单共享最多 24 轮。[本地演练](../../backend/src/modules/employees/domain/rehearsal.ts)走预定策略。 | 工作台展示当前阶段、分工版本、回信、求助、审批、核账和停止入口。 |

**脚本发言单独计数。** [项目讨论](../../shared/domain/collaboration/project.ts)与会议本地发言调用 [scriptedSpeech](../../shared/domain/office/sessions.ts)。离线直接登记轮次。连接服务时，先随公司变更保存，再由[发言回执](../../frontend/modules/platform/application/speechReceipts.ts)按发言编号补登，最近 128 个编号按员工去重。只重试登记，不发送发言原文，也不触发模型。群聊已有消息时会话轮次可能仍在等待同步。

## 兼容路径与退役条件

[全局规范](../../agent.md#自主执行与平台边界)要求旧版兼容明确标注和隔离，维护时写清差距和兼容路径。下表列出仍在运行的兼容路径，以及满足哪些条件后可以移除。条件是工程前提，不是排期；移除前仍要在版本记录提前说明，并按模块回归。

| 兼容路径 | 当前调用方 | 退役条件 | 需要处理的存量 |
| --- | --- | --- | --- |
| 值班票据：私聊 M2、智能处理 M8、目标派工 M7、主管托管 M11、资料核查 M6、项目成稿与封面 M3、返工 M4、群聊与会议发言 M3/M16、周期摘录 | 排队提交：交代工作、目标派工、项目拍板、返工经 [DutyClient](../../frontend/modules/platform/application/duty.ts)。交互式请求：[modelFor](../../frontend/modules/platform/application/workspace.ts) 还承载公司助手的规划循环与会议发言、组队、员工闲聊、M64 交付项目、质量评审、模型评测、沙箱与技能运行、会议室讨论 | 按类别分步：① 智能处理 agent 只剩旧选项，可先移出准入；② 私聊、核查、托管、返工的模型档改走自主单前，需接受交稿另存为新文件、不回写原任务、原文引用与「按建议派工」失效；③ 本地摘录类需新增「登记本地轮次」或自主单的本地摘录引擎；④ 成稿要能写回项目正文并接设计师，群聊要有「以员工身份发言」的采用方式，会议要有逐轮发言的自主形态；⑤ 交互式请求改为不经票据的单次计费调用后，才能删除票据执行器。周期摘录要在关页后由服务端执行，保留 | 先停提交、再删结算：浏览器存档 `duty.pending/ack` 清空并过一个版本后，才删对账与恢复。值班库 runs 表历史回执只读保留，`dutyKinds` 保留供历史筛选；自主单共用的预算账本与 beginTurn 不动 |
| 值班团队 M13/M29 | [团队协作面板](../../frontend/modules/collaboration/views/TeamworkPanel.tsx)的旧团队表单与后台列表、[自主调度 M35](../../frontend/modules/employees/views/SchedulingPanel.tsx) 的团队排程、流程关联（ProceduresPanel）、公司助手的组队与协作控制 | ① 分工 plan_work 支持依赖排序（上游交付自动传给下游）；② 自主单支持本地摘录团队；③ M35 与流程关联改用自主单；④ 公司助手改用 team_plan / work_assign。满足后再删 teams.ts 与模型协作执行器，离线本地协作保留 | 删除前先把 team_runs 建表迁入值班库初始化（否则全新库启动失败），并在启动时逐行清理未结束团队：解除预留，已发出的回执标为待核对、未发出的标为已取消，写一份已停止交付。浏览器中的 `duty.ledger.teams` 会被整体替换，无需迁移；`c.m13.runs` 与带 teamRun 的回执作为历史保留 |
| M48 页面内决策循环 | **已退役（0.100）** | 自主工作单新增 `sum_lines` 后，工作台面板、公司助手模块和用例已删除；开放日链路改为 49→50→51→52 | 无持久化状态。执行观测保留模块 48 标签以读取历史轨迹 |
| 直连网关 `generate` | 自行组装网关的嵌入方、网关安全测试 | 见[网关设计](gateway.md#兼容入口与退役条件) | 无 |
| 旧传输信封（`CONSORS_RUNTIME_ENTRIES=legacy`） | 降级到旧版服务程序时的回退开关，见 [M80](../M80.md) | 不再支持降级到 0.79 及以前的服务程序 | 无 |
| 原 Swift Mac 客户端 M62 | Intel Mac 与"不装 Node 的离线版"用户 | Tauri 桌面版提供 x86_64 构建，或明确停止支持 Intel Mac；Tauri 的离线体验与菜单栏提醒覆盖原功能 | 两者存档独立，按 [M112](../M112.md) 的导入流程迁移 |
| 前端离线执行 | 单文件版 Consors.html | 不退役。它是离线体验的一部分，只运行本地摘录，模型任务直接提示改用本机服务 | 无 |
| 带里程碑编号的导出别名（`create68`、`charge72`、`decide71`、`open72`、`tools70`、`interact70`、`reply70`、`*69`） | **已移除（0.100）** | 测试和维护脚本已改用业务名称，兼容入口文件保留原路径、只导出业务名称 | 无 |

## 底层抽查

- **工具响应释放。** 初查[工具网关](../../backend/src/modules/tools/registry.ts)时，非法 MCP 会话标识和错误响应类型会在读取正文前抛错，已有响应流缺少清理。若读取器的取消操作迟迟不返回，等待取消完成还会拖住调用。[专项用例](../../tests/tool-stream-cleanup.test.mjs)用受控响应核对这些分支及停止后不重发。
- **模型协议边界。** 初查[单步规划](../../backend/src/modules/employees/application/planner.ts)时，应用层直接拼装 Chat Completions 请求，[决策校验](../../backend/src/modules/employees/domain/decision.ts)读取供应商回复字段。替换框架时应由适配层处理请求格式、流与用量映射，平台保留动作校验、授权和结算。

## 进展与剩余边界

1. **统一可见状态。** [只读接口](../../backend/src/modules/employees/application/work-status.ts)按空间与可选员工合并两类回执，按版本和游标取短页。用户在[工作状态](work-status-desk.md)查看当前步骤和下一步，打开原入口再读取详情或批准。原[整块看板](../../backend/src/modules/employees/adapters/board.ts)在工作变化后仍可能返回完整记录。未登记的页面计算和离线脚本没有服务端状态。
2. **按工作需要转派。** [六类来源](work-transfer.md)仅用明确选择的资料生成草稿，独立授权后进入 M71 的循环。依据充分时直接交付，冲突时可[局部改派](../../backend/src/modules/employees/application/plan-work.ts)或求助。[无进展保护](work-loop.md)覆盖同错、内部工具交替报错及三类相同查询。任意外部插件结果的业务价值仍由员工判断，整单限额兜底。
3. **隔离底层实现并保留失败语义。** [旧 Pi 路径](../../shared/domain/employees/pi.ts)原先直接依赖框架事件流。0.79.0 已引入[短任务驱动](pi-boundary.md)、[模型协议适配](decision-adapters.md)，并修复[工具响应回收](tool-stream-cleanup.md)和旧短任务撤权窗口。升级时通过可替换的单步接口验证超时、取消、错误响应体释放、费用与迟到结果。[异步调用](../../backend/src/modules/employees/application/calls.ts)先存调用编号再发出，回写前重查身份和授权。若已确认的外部调用在收到回执前中断，[重启恢复](../../backend/src/modules/employees/application/recovery.ts)须停在待核对，不得自动重发。该情形与可重复登记的脚本发言分开验收。

分模块复验时，分别选用[跨入口会话](../../tests/unified-sessions.test.mjs)、[协商与分歧](../../tests/negotiation-planner.test.mjs)和上面的工具响应用例。本记录不代表用例已执行。
