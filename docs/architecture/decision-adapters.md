# 自主工作单的模型与工具边界

[总体核查](autonomy-review.md) · [短任务驱动](pi-boundary.md) · [工具回收](tool-stream-cleanup.md) · [契约测试](../../tests/decision-adapter.test.mjs)

## 谁控制循环

[运行时](../../backend/src/modules/employees/runtime.ts)组装可信适配器。[调度器](../../backend/src/modules/employees/application/scheduler.ts)依工作单、人员、当前授权和最新回执选择可运行项。每人同时只有一轮决策。等待工具、审批或其他员工时释放执行位置。每个根单和所有分项合计最多 24 轮。

```mermaid
flowchart TD
  A["读取当前工作状态"] --> B{"可继续决策"}
  B -->|已撤权或耗尽额度| H["停止或求助"]
  B -->|就绪| C["员工选择动作"]
  C -->|交付或求助| D["平台核对交付条件"]
  C -->|需要能力或同事| E["复核工具、范围和参数"]
  E -->|需要确认| F["等待批准或回信"]
  E -->|可执行| G["记录工具结果与费用"]
  F -->|收到有效回执| G
  G --> A
  G -->|外部结果不明| I["暂停核账"]
```

调度器在扣下一轮前检查最近三到四条持久化观察。三次同名同错、四次内部工具交替同错、三次同参数同结果的指定只读查询会转求助。新证据、回信、审批或恢复会中断相应序列。只在模型模式提供按轮重算的 workState 摘要，参数、权限和计量仍由平台核验。外部回执不明时进入人工核对。见[范围与反例](work-loop.md)。

## 模型协议 v1

[规划器](../../backend/src/modules/employees/application/planner.ts)决定岗位指引、可见证据和低信任观察。[领域规则](../../backend/src/modules/employees/domain/decision.ts)验证工具名、参数、正文、计量、截断和凭据回显。Chat Completions 的消息、工具调用和用量字段归[协议适配器](../../backend/src/modules/employees/adapters/decision-model.ts)所有。

可信的进程内扩展可通过 `openHarness({modelAdapter,...})` 注入同步 JSON 编解码器。平台默认使用 `chatCompletions`。在[模型中心](../M33.md)选择原生协议时，由[协议转换](../../backend/src/providers/protocols.ts)直接编码请求，并在解码前统一单步回执。v1 自定义 `encode` 只用于 Chat 路由，`decode` 接收转换后的单步数据。模型不能改写协议或请求目标。

| 调用 | 契约 |
| --- | --- |
| `version` | 当前接受数值 1。未知版本在请求前拒绝。 |
| `encode({model,system,input,tools})` | 接收模型名、指引、当前任务输入和工具定义副本。返回保留原模型名的 JSON 请求对象，序列化上限 1 MiB。没有请求地址、凭据、账本、完整员工对象或回调。 |
| `decode(data)` | 从响应对象转换出单步文本 `{kind:'text',content,usage}` 或一次工具请求 `{kind:'call',name,arguments,usage}`，其中 arguments 是 JSON 字符串。用量为 input 和 output。截断置 truncated。多动作、拒绝或不兼容结果仅提交已知用量。 |

[平台传输与计费](../../backend/src/modules/employees/adapters/models.ts)按本单绑定复查路由和费率，登记一次预算后发出一次请求。传输使用固定目标、禁止重定向、90 秒超时和有界响应。发送后的解码异常不能伪造“未发送”或账单。终止操作、计费及审计仍由平台控制。现有适配器支持相同传输约定下的协议替换。新增鉴权方式、流式事件和其他传输协议需独立适配及复验。此接口只供可信代码使用，不能隔离任意进程内代码。

## 工具与扩展

[目录](../../backend/src/modules/employees/application/tool-directory.ts)按每次决策的任务和员工生成，名称冲突即拒绝。M69 将内置能力、M55 插件、技能和 MCP 注册为工具，M70 注册同事操作，M75 注册经验。协作变更必须在同一工作树内提交。MCP 逐次确认，绑定参数、授权及调用编号。域外扩展通过数据描述和既有受限执行器接入，不接触内部状态。遗忘经验或撤回授权时，停止相关工作树，迟到结果作废。

未来面向外部的 SDK 应独立定义版本协商、能力清单、作用域、事件游标、幂等与取消、不确定回执和错误兼容性。不得直接导出内部驱动、SQLite、运行时对象或授权数据。当前没有对外发布该 SDK。升级时先验证受控替代协议、重名、越权、超时和计量，再复验默认协议。回退可移除注入并恢复匹配版本，核清未决回执后再启动。
