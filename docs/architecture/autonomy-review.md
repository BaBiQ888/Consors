# 员工自主执行与跨入口审查

2026-12-19 · 以 0.78.0 主要入口为基线，补记 0.79.0 · [全局规范](../../agent.md) · [会话边界](unified-sessions.md) · [员工运行时](employees.md)

**同一员工已能在多个入口沿用会话。工作进度和决策方式仍由各入口分别管理。** 本次按源码追踪，未调用模型、外部工具或真实工作区。后续扩展自主工作单的工具目录时，应单独核对旧入口是否获得了同样的能力。

## 共享范围

[服务启动](../../backend/bootstrap/services.mjs)把一个[调度器](../../backend/modules/employees/application/sessions.mjs)交给值班与自主工作单。按客户端、公司、员工串行决策，其他员工可并行。进程默认最多 8 人执行、256 项等待，每人最多 32 项等待。[会话表](../../backend/modules/employees/adapters/sessions.mjs)按空间和员工唯一，保留编号、轮次、最近入口及确认偏好。任务材料、发言原文、工具授权和费用各有归属。[会话摘要](../../frontend/modules/employees/views/SessionNotice.tsx)只能回答会话身份和历史轮次，当前工作要查对应任务。

旧入口经[派单](../../frontend/modules/platform/application/dispatch.ts)或[交互式模型请求](../../frontend/modules/platform/application/workspace.ts)提交票据，由[值班服务](../../backend/modules/workforce/application/duty.mjs)按执行人进入会话。[本地队列](../../frontend/modules/platform/application/localSessions.ts)仅覆盖离线派单路径，离线存档与服务会话隔离。不能据此推断每个前端计算都占用了员工会话。

## 入口核对

| 入口与调用链 | 谁决定下一步、授权到哪里 | 用户能核对的状态 |
| --- | --- | --- |
| [私聊 M2、智能处理 M8](../../frontend/modules/employees/application/tasks.ts) → [票据执行](../../shared/application/execution.ts) → [runPi](../../shared/domain/employees/pi.ts) | 授权本次资料后按本人入队。普通私聊读取资料后生成一次，智能处理可从限定的内置工具中选一次动作。Pi 内部步骤数与模型请求数分开计算。 | [交付面板](../../frontend/modules/employees/views/Delivery.tsx)显示处理步骤、待授权、补料和结果。 |
| [目标派工 M7、主管托管 M11](../../shared/application/runDelegation.ts) → [分项执行](../../shared/domain/employees/runMission.ts) | M7 按既定计划执行。M11 可让主管模型调用一次 `assign_team`，随后本地摘录。各阶段按实际员工排队，主管等待时释放执行位。 | [目标任务](../../frontend/modules/employees/views/Mission.tsx)及值班回执记录分工和产出。 |
| [团队 M13、后台 M29](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) → [团队队列](../../backend/modules/workforce/application/teams.mjs) → [协作流程](../../shared/domain/collaboration/teamwork.ts) | 后台模型请求逐人入会话。模型可拆分、指定依赖、按授权读原文或调用本地技能，主管最多两轮复核。流程限定了可选动作，未接通自主单的 MCP 审批。 | 面板显示阶段、请求数、已缓存步骤及预算暂停。中断后核对再继续。 |
| [项目群聊 M3](../../frontend/modules/collaboration/views/Meeting.tsx) → [TeamQueue.ask](../../frontend/modules/collaboration/application/team.ts) | 单次授权真实发言人回复。点名全体时由负责人回答。群内其他员工不会自动接单。 | 群聊显示准备发言、模型和用量，发言人可查会话。 |
| [智能会议 M16](../../frontend/modules/collaboration/views/MeetingsPanel.tsx) → [会议轮次](../../shared/domain/collaboration/meetings.ts) → 交互式模型请求 | 模型发言按本人提交 `reply`。连续发言由会议规则推进，逐轮写回。没有开放选工具、改派或 MCP 的权限。 | 显示发言、议题、剩余额度，允许暂停和插话。 |
| [项目成稿 M3](../../frontend/modules/collaboration/application/team.ts) 与 [返工 M4](../../frontend/modules/projects/application/revisions.ts) → 票据执行 | 成稿保存正文后交给设计师，封面可单独重试。返工按指定版本和批注交给原编辑，模型修改另行确认。 | [返工表单](../../frontend/modules/projects/views/RevisionForm.tsx)和项目记录保留批注、待处理尝试及版本。 |
| [交付项目 M64](../../frontend/modules/projects/application/execution.ts) | 按已排好的依赖执行，批次内同人串行。模型分项通过交互式请求入会话，本地摘录由页面或 Worker 计算。 | [执行面板](../../frontend/modules/projects/views/ExecutionPanel.tsx)按分项展示执行、失败和重试。 |
| [本地规划 M43](../../frontend/modules/employees/application/planning.ts) 与 [模型决策 M48](../../frontend/modules/employees/application/decisions.ts) | M43 按审核后的步骤计算。M48 模型按观察选下一步，每次经值班票据入会话，最多 8 轮，工具限查找、核算、摘录、补料和交付。 | M48 可以暂停并再次授权，续跑依赖页面内存。 |
| [周期任务与巡检](../../backend/modules/workforce/application/schedule.mjs) | 定时或手动触发本地 `extract` 票据，按员工入队。日历触发与异常摘要均由规则决定。 | [调度面板](../../frontend/modules/employees/views/SchedulingPanel.tsx)及值班回执展示计划和执行结果。 |
| [自主工作单 M68–M75](../../frontend/modules/employees/views/HarnessDesk.tsx) → [运行时](../../backend/modules/employees/runtime.mjs) → [决策调度](../../backend/modules/employees/application/scheduler.mjs) | 单人和多人共用有界循环。模型根据本单观察选动作，[工具](../../backend/modules/employees/application/tools.mjs)按授权提供插件、技能说明和 MCP，[协作](../../backend/modules/employees/application/messages.mjs)按成员开放。MCP 逐次确认。[个人经验](experience-tools.md)须用户确认并按人授权，是否读取由员工决定。根单与子单共享最多 24 轮。[本地演练](../../backend/modules/employees/domain/rehearsal.mjs)走预定策略。 | 工作台展示当前阶段、分工版本、回信、求助、审批、核账和停止入口。 |

**脚本发言单独计数。** [项目讨论](../../shared/domain/collaboration/project.ts)与会议本地发言调用 [scriptedSpeech](../../shared/domain/office/sessions.ts)。离线直接登记轮次。连接服务时，先随公司变更保存，再由[发言回执](../../frontend/modules/platform/application/speechReceipts.ts)按发言编号补登，最近 128 个编号按员工去重。只重试登记，不发送发言原文，也不触发模型。群聊已有消息时会话轮次可能仍在等待同步。

## 底层抽查

- **工具响应释放。** 初查[工具网关](../../backend/modules/tools/registry.mjs)时，非法 MCP 会话标识和错误响应类型会在读取正文前抛错，已有响应流缺少清理。若读取器的取消操作迟迟不返回，等待取消完成还会拖住调用。[专项用例](../../tests/tool-stream-cleanup.test.mjs)用受控响应核对这些分支及停止后不重发。
- **模型协议边界。** 初查[单步规划](../../backend/modules/employees/application/planner.mjs)时，应用层直接拼装 Chat Completions 请求，[决策校验](../../backend/modules/employees/domain/decision.mjs)读取供应商回复字段。替换框架时应由适配层处理请求格式、流与用量映射，平台保留动作校验、授权和结算。

## 优先顺序

1. **先统一可见状态。** 以同一员工同时接到私聊、返工和自主单为例，分别核对执行人、工作编号、步骤、等待原因、下一步操作和结果。优先从值班回执与工作单生成共同摘要，保留各自的详情和审批命令。[工作单读取](../../backend/modules/employees/application/commands.mjs)已有未变化和仅会话变化的快路径，工作变化仍会投影[整块看板](../../backend/modules/employees/adapters/board.mjs)。新增列表应按工作编号和修订增量读取，原文及历史按需打开。
2. **再迁移自主决策。** 从 M8 需要继续查证的场景开始，保留原有单次授权，另经用户确认目标、成员、工具和轮次后进入共享工作单。对照“证据充分”和“同事指出冲突”两种输入，核对是否允许直接交付、继续查证、[局部改派](../../backend/modules/employees/application/plan-work.mjs)或求助。0.79.0 已验证连续三次同名工具报同一错误时转求助。仍须核对多种错误交替出现或反复返回无用结果的情形。
3. **隔离底层实现并保留失败语义。** [旧 Pi 路径](../../shared/domain/employees/pi.ts)原先直接依赖框架事件流。0.79.0 已引入[短任务驱动](pi-boundary.md)、[模型协议适配](decision-adapters.md)，并修复[工具响应回收](tool-stream-cleanup.md)和旧短任务撤权窗口。升级时通过可替换的单步接口验证超时、取消、错误响应体释放、费用与迟到结果。[异步调用](../../backend/modules/employees/application/calls.mjs)先存调用编号再发出，回写前重查身份和授权。若已确认的外部调用在收到回执前中断，[重启恢复](../../backend/modules/employees/application/recovery.mjs)须停在待核对，不得自动重发。该情形与可重复登记的脚本发言分开验收。

分模块复验时，分别选用[跨入口会话](../../tests/unified-sessions.test.mjs)、[协商与分歧](../../tests/negotiation-planner.test.mjs)和上面的工具响应用例。本记录不代表用例已执行。
