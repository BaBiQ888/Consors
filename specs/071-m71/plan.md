# M71 自主规划 · 技术设计

## 职责与边界

每轮依据员工职责、目标、可用能力及已有证据选择下一步。模型可请求工具、交稿或求助。服务端拥有授权和执行权。本地演练使用固定摘录和复核流程，只验证链路。
[单轮决策](../../backend/src/modules/employees/application/plan-turn.ts)仅依赖决策端口，[员工模型装配](../../backend/src/modules/employees/planner.ts)注入具体适配器。旧导入路径保留。

## 入口与依赖

[HarnessDesk.tsx](../../frontend/modules/employees/views/HarnessDesk.tsx) 收集参与人、资料和路由确认。0.99.0 起新建自主单只走已配置的员工模型，内部上限由[执行策略](../../frontend/modules/employees/application/executionPolicy.ts)提供。固定流程保留在开发验证和旧单兼容入口。[openHarness](../../backend/src/modules/employees/runtime.ts) 复查 M33 模型配置并向公司账本申请额度，M68 调用 [decideTurn](../../backend/src/modules/employees/application/planner.ts)，传入 M69 和 M70 的可用工具。

## 数据与接口

`catalog` 组装参数定义并加入 `finish` 和 `help`。`context` 只选取本任务的工具观察和往来消息，优先保留近期内容，省略已撤权工具的旧结果。`interpret` 将单步响应转换成动作及输入、输出用量，缺失数量保持未知。

实现分层见[decision.ts](../../backend/src/modules/employees/domain/decision.ts)、[rehearsal.ts](../../backend/src/modules/employees/domain/rehearsal.ts)、[models.ts](../../backend/src/modules/employees/adapters/models.ts)。

## 关键流程与设计取舍

每轮至多一次请求，最长等待 90 秒。函数调用必须匹配当轮目录并通过参数检查，执行结果写入任务后再决策。既无有效动作又无可用计量的回复交由 M72 暂停核账，不能视为已取得回执。

### 工作目标与交付证据

对应 A90、A101–A103、A107–A109 和[办公室实测](../../docs/acceptance/office-usability.md)。模型返回、员工交稿、用户验收各有独立状态。平台在[准入](../../backend/src/modules/employees/domain/orders.ts)时为带来源版本的新模型单及新补料、返工单设置内部字段 `outcomeVersion=1`。协作子项沿用本单的根版本，但各自只能使用本人本项的工具证据。版本跟随持久化工作单，参与授权绑定，不在看板上展示。调用方不可指定该字段。

| 模型动作 | 平台处理 |
| --- | --- |
| `finish({outcome:"draft",text})` | 目标没有指定必用工具，员工明确交稿。写作不必先空跑工具。仍检查邀请和当前计划是否结束 |
| `finish({outcome:"tool",toolNames:[...],text})` | 逐一核对指定函数的最近执行记录和当前授权，缺少有效证据时转求助 |
| `help({text})` 或 `finish({outcome:"blocked",text})` | 保留具体原因，进入求助，不生成验收版本 |
| 新协议收到纯文本、缺少成果类型或未列出依赖的工具 | 保留说明并求助，不根据自然语言关键字判断完成，不重发请求 |

[调度器](../../backend/src/modules/employees/application/scheduler.ts)在用量结算后、完成写入前只重读一次当前工具目录。[决策规则](../../backend/src/modules/employees/domain/decision.ts)接收最多 16 个不重复的工具函数名，每项至多 64 字符。只接受同项、有调用编号、成功、未截断且工具族和版本匹配的结果。已撤权、仅审批、失败、同事或旧单的回执均不符合条件。授权允许使用工具，用户是否要求必用某项工具由员工根据目标判断。平台能验证员工申报的工具回执，无法单凭回执确认所有自然语言目标均已达成。

旧单、未绑定来源版本的兼容入口仍可使用纯文本和旧式交稿。升级时无需改表或重写在途任务。同编号重放沿用首次受理的版本。回退前先结束新协议任务，避免旧版按纯文本处理新回执。没有新增计费步骤、自动重试或模型调用。分模块复验用 `make test FILE=tests/delivery-outcome.test.mjs`，检查阻塞说明、真实工具记录、旧单恢复和不依赖工具的文稿。

## 异常与验证

[m71.test.mjs](../../tests/m71.test.mjs) 以受控响应验证证据变化引发求助或复核、非法调用拒绝、回执缺失和不自动重发。真实模型选工具与事实判断质量需另测。

[预算适配器](../../backend/src/modules/employees/adapters/models.ts)仅在真实传输边界提取连接错误类别，丢弃上游声称的未发送标记、用量与异常原文。登记后只结算一次。无可靠回执时，[调度器](../../backend/src/modules/employees/application/scheduler.ts)将已知类别转换为固定提示，追加原核账说明，工作单保持待核对。重启恢复和工具执行异常仍使用通用说明。见[员工分层测试](../../tests/employee-layers.test.mjs)和[连接恢复复验](../../docs/acceptance/model-connections.md#连接失败与恢复)。

## 跨层回归

- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)

## 0.74.0 执行与资源约束

调用前核对有效员工偏好和模型路由。当次模型回复限时 90 秒，解码后最多 1 MiB，取消时释放读流。

[实现](../../backend/src/modules/employees/application/planner.ts) · [设计与恢复](../../docs/architecture/service-resources.md) · [service-resources.test.mjs](../../tests/service-resources.test.mjs)

## 0.77.0 多人并行复核

[规划器](../../backend/src/modules/employees/application/planner.ts)向有条件的员工提供多人复核，最新一组问题和回复按人保留空间。[演练](../../backend/src/modules/employees/domain/rehearsal.ts)按名单分配非空行，模型模式由员工判断是否分工。见[规划设计](../../docs/architecture/parallel-planner.md)和[规划用例](../../tests/parallel-planner.test.mjs)。详见 [M73 技术设计](../073-m73/plan.md)。

## 0.78.0 员工自主协商与动态任务拆解

[规划器](../../backend/src/modules/employees/application/planner.ts)给负责人提供当前版和未被替换的分项证据。[协商演练](../../backend/src/modules/employees/domain/negotiation.ts)演示按原文反馈决定改派或求助。见[协商规划](../../docs/architecture/negotiation-planner.md)和[专项验证](../../tests/negotiation-planner.test.mjs)。详见 [M74 技术设计](../074-m74/plan.md)。

## 个人经验与决策循环

[模型适配器](../../backend/src/modules/employees/adapters/decision-model.ts)负责协议转换。[决策规则](../../backend/src/modules/employees/domain/decision.ts)只接收统一的单步输出。规划器按当前授权和成功工具回执决定是否在用户观察中提供方法。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

模型每轮看到本人进度和当前协作统计，自己决定是否查证或交付。重复无进展时在扣下一轮前求助。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/application/planner.ts)与[复验用例](../../tests/work-loop.test.mjs)。

## M33 多协议接入

员工决策和普通生成共用[协议转换](../../backend/src/providers/protocols.ts)。模型从本轮平台授权目录中选择动作，工作单和周期任务在发出请求前复核路由绑定。切换连接不创建员工新会话，不授予工具，也不重发最后一轮。[联调证据](../../docs/acceptance/model-connections.md)。

## 交稿说明与回执

[本机模型](../../docs/acceptance/local-follow-up.md)曾把可用技能误当成执行凭证。模型工具说明与决策提示现在区分文字复核和指定工具交付。无指定工具时查阅材料或询问同事不改变文字成果类型。对指定工具继续检查本人本项的成功回执，[反例](../../tests/delivery-outcome.test.mjs)验证目录中的真实函数名不能代替执行。

助手查到工单后可直接核对授权、轮次、消耗和交稿版本，或下载交稿。两个操作均不触发业务验收。隔离实测把本轮实际交付与原单编号、交稿版本、尝试次数及下载正文核对。

## OpenAI Chat 请求体只拼一处

平台供应商（直连与值班）和员工默认决策适配器原先各写一份 OpenAI Chat 请求体。现由[协议层](../../backend/src/providers/protocols.ts)的 `openAiChatBody` 统一拼装，调用方各自选择工具约束：供应商有工具时用 `required`，决策适配器用 `auto` 并关闭并行调用，发出的字段与此前一致。两边的解码仍分开：供应商把回执校验成正文与用量，决策适配器按 v1 契约返回原始类别交给领域层判定，后者可以被第三方适配器整体替换，所以不并入供应商。

同一轮清理中核对了值班阶段、团队协作和自主单计费三处"预留额度、标记调用中、发请求、计价、确认回执"的流程，决定不合并：团队需要把检查点和回执写进同一事务，值班阶段先记用量再确认回执，自主单计费走员工侧的调用登记。若统一顺序，`accept()` 判定请求已失效时会把旧回执写回库里，可能覆盖已取消的状态。

复验：`model-protocols`、`model-provider`、`gateway`、`m71`、`audit`、`m30`、`parallel-planner`、`negotiation-planner` 各自单独运行，以及 `interface` 中 `^M6 hosted audit gates model tool use`。

公司助手核对原单时同时提供工具授权和员工后台的操作说明，便于从实际 grants 核准撤权对象。目录关联仅影响可发现性，检查工单不会自行变更权限或中断工作。
