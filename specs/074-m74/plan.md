# M74 员工自主协商与动态任务拆解 · 技术设计

[使用说明](../../docs/M74.md) · [通信协议](../../docs/architecture/negotiation-protocol.md) · [模型与演练](../../docs/architecture/negotiation-planner.md) · [工作台](../../docs/architecture/negotiation-desk.md) · [复验记录](../../docs/acceptance/M74-M74.md)

## 职责与边界

让员工提出有依据的异议，由负责人决定查证、调整工作、求助或交稿。保留工作单内的历史分工，当前进度只采用每项最近一次有效指派。各员工沿用 M68 的长期会话，同一人依次决策，不同人可并行。M69 负责授权。所有成员均可读本单原文，系统不会把其他分项的答复或负责人的个人配置复制给接单人。审批、核账与对外发布仍是独立操作。

## 入口与依赖

| 层次 | 模块 | 责任 |
| --- | --- | --- |
| 工作台 | [派工](../../frontend/modules/employees/views/HarnessDesk.tsx)、[记录整理](../../frontend/modules/employees/hooks/harnessClient.ts)、[版本卡片](../../frontend/modules/employees/views/NegotiationProgress.tsx)、[样式](../../frontend/styles/harness.css) | 载入示例、确认授权、显示改派依据与历史意见 |
| 领域逻辑 | [准入](../../backend/src/modules/employees/domain/orders.ts)、[演练入口](../../backend/src/modules/employees/domain/rehearsal.ts)、[书店协商](../../backend/src/modules/employees/domain/negotiation.ts) | 检查模式和整单上限，依据本地演练材料决定是否复查 |
| 应用服务 | [组装](../../backend/src/modules/employees/runtime.ts)、[规划](../../backend/src/modules/employees/application/planner.ts)、[计划状态](../../backend/src/modules/employees/application/plan-work.ts)、[通信](../../backend/src/modules/employees/application/messages.ts)、[调度](../../backend/src/modules/employees/application/scheduler.ts) | 仅向符合条件的负责人提供工具，整批投递，按版本和员工接收回复，核对最终交稿条件 |
| 一致性与存储 | [计划校验](../../backend/src/modules/employees/application/plan-journal.ts)、[事务恢复](../../backend/src/modules/employees/application/recovery.ts)、[原文去重](../../backend/src/modules/employees/adapters/review-sources.ts)、[看板](../../backend/src/modules/employees/adapters/board.ts) | 恢复时核对分项与实际子单，拒绝异常引用，避免重复返回原文 |

## 数据与接口

0.99.0 的正式页面只提交员工模型工作单，按工作目标和许可名单决定可协作范围。以下本地参数仅用于开发验证与历史兼容。沿用自主派工接口，本地新增 `negotiation: true`，与 `parallelReviews` 互斥。需 3 人和至少 11 轮。已授权内容发生变化须重新确认。未开启时保持旧指纹，模型工作单不接受本地演练开关。

模型可选 `plan_work({base, reason, requests})`。首版 `base=0`，后续须提交当前版本。按 `part` 精确匹配分项，`to` 指定同事，`text` 指定要求。改名视为新增，不能用改名绕过未处理的求助。每单只允许 3 版和 4 个不同分项，限制反复派单与历史增长。人员、字段、剩余轮次或版本任一不符时整版不投递。

根单先记 `plan`，再为每项写 `sent`。子单首条为 `received`，根单按调用、版本、员工和分项核对 `reply`。已记录每项要求和理由，工具观察不再重复保存整组参数。每版均须收齐后才能改派。协议字段和合成样例见[分工协议](../../docs/architecture/negotiation-protocol.md)。

## 关键流程与设计取舍

1. 员工按授权使用工具并回复。依据不足或意见冲突时，员工可用 `help` 给出证据和调整建议。负责人等候期间释放执行位置。最后一份有效回信只唤醒一次。
2. 负责人可对同一分项调整要求或更换员工，也可以新增工作。新指派立即替代同名旧回复。未变项沿用原版本。历史卡片保留旧建议，模型输入只保留当前各项的问题和答复。M73 单次复核与 M74 分工共存时，分别给两类回复保留空间。
3. 仅当每个当前分项都是 `done` 时才允许成功交稿。若负责人在分项仍需帮助时强制交稿，调度器丢弃这份正文，转为求助并指出未解决的分项。程序核对完成状态，事实是否充分仍由负责人判断。
4. 本地演练按固定书店格式独立验证分歧、确认和缺失三条路径。模型模式允许自由决定下一步，不能把固定演练当成模型能力证明。

## 资源与存储

- 每单最多 24 轮，同一员工一次只占一个决策位置。调度、取消、模型单次 90 秒超时和结果不明时暂停核账沿用原机制。等待分项不额外建立监听器或轮询。计划按事件重建，仅保留最多 4 个当前分项。模型历史序列化上限为 32,000 个 UTF-16 代码单元。
- 沿用 [SQLite](../../backend/src/modules/employees/adapters/sqlite.ts) 的 `m72_state(scope PRIMARY KEY, body)`。按客户端和公司构成的键查主键索引。任务和版本仍在同一 JSON 中，根单、子单和会话原子提交。没有独立的分项表或额外文件，不增加索引和外键。应用层双向校验分项与子单，校验所有版本的收发归属、结果及状态。启动仍遍历各空间，变更时仍序列化整个空间。
- 协商子单与根单相同且超过 128 个代码单元的原文使用 `sourceFromRoot`。同一根单内，内置 `read_source` 的带行号长文本超过 256 个代码单元且完全一致时，用 `readFromRoot` 指向根单对应读取调用。仅在还原授权归属后解析，拒绝错配。其他工具结果和回信单独保留。清除结束的工作单时连同其子单一并移除。
- [读取服务](../../backend/src/modules/employees/application/commands.ts)继续按修订号返回未变化标记或会话增量。首次打开或任务变化仍可能返回公司看板。协商看板保留一份原文，较长的完整读取记录折叠为提示。被拦截分支及其下游的目标、结果与记录不返回正文。未增加按分项请求。实测样本见[本轮验收](../../docs/acceptance/M74-M74.md)。

## 异常与验证

- [协议测试](../../tests/negotiation-protocol.test.mjs)验证非法请求、过期版本、整组拒绝、逆序回复、局部改派与重放。
- [规划测试](../../tests/negotiation-planner.test.mjs)验证冲突、一致、缺失、授权与长历史裁剪。
- [运行测试](../../tests/negotiation-runtime.test.mjs)使用[隔离环境](../../tests/work-order-fixture.mjs)核对改派后重启、三版增项、计量、跨单会话、损坏存档、撤权和不确定回执。
- [界面测试](../../tests/negotiation-desk.test.mjs)验证示例授权、旧意见与当前进度、重复消息和未转交内容。

## 开源协作与维护

本次未增加依赖。遵守[项目规范](../../agent.md)，按[验收记录](../../docs/acceptance/M74-M74.md)逐模块复验。不要把客户资料、模型密钥或运行数据库放入测试与提交。旧单没有计划事件时沿用原行为。前后端应同步升级。升级前停服备份数据目录和浏览器存档。旧服务无法恢复新版计划，回退前先核账并结束相关任务，停服另存新数据，恢复匹配的旧服务和旧备份。

## 个人经验与决策循环

分项交付后仅允许从本人可见的子单提炼方法。分项读取经验需要根单为该员工单独授权，其他同事只接收其正常工作答复。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

当前分工统计使用最新版本，已被改派的旧回复不能充当现行证据。保留同事回信以便重新决策。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/application/loop-state.ts)与[复验用例](../../tests/work-loop.test.mjs)。
