# M83 统一工具与插件生态

[使用与回退](../../docs/M83.md) · [验收记录](../../docs/acceptance/M83-M83.md)

## 职责与边界

员工根据工作目标、当前证据、剩余额度和工具结果选择行动。平台确定本轮可见工具，执行前复查，按调用编号保存结果。沿用同一员工的长期会话。等待审批和外部响应期间释放员工决策位置。受邀人接受前只开放回应和求助。

平台适配器保有执行权。插件清单仅表示有限的文本操作，Skill 只返回指引。第三方不可注册进程内代码。工具市场单独手动操作的网页、应用和离线演练维持原范围。公开 SDK 和远程插件代码运行环境不在本期范围。

## 入口与依赖

- [插件中心](../../frontend/modules/tools/views/PluginsPanel.tsx)通过[安装快照](../../frontend/modules/tools/application/plugins.ts)核对插件版本和员工。见[存储与旧记录](../../docs/architecture/tool-install.md)。[技能市场](../../frontend/modules/tools/views/SkillsPanel.tsx)调用[定义规则](../../shared/domain/tools/skills.ts)，对比、更新和回退 [Skill 与 MCP](../../docs/architecture/tool-revisions.md)。
- [原入口](../../frontend/modules/employees/views/EntryConsent.tsx)和[员工后台](../../frontend/modules/employees/views/HarnessDesk.tsx)共享[目录投影和权限同步](../../frontend/modules/employees/hooks/harnessClient.ts)。[服务装配](../../backend/src/modules/employees/runtime.ts)注入提供方与签名函数。[工具注册](../../backend/src/modules/employees/application/tools.ts)沿用定义摘要和分项授权。
- [统一目录](../../backend/src/modules/employees/application/tool-directory.ts)按[契约](../../backend/src/modules/employees/domain/tool-contract.ts)构建公开条目。[模型接口](../../backend/src/modules/employees/domain/decision.ts)只发送名称、附带版本与风险的说明、参数结构。[记忆](../../backend/src/modules/employees/application/memory-tools.ts)按本人可见条目收窄参数。[规划器](../../backend/src/modules/employees/application/planner.ts)将失败码和截断标记作为下一轮观察。
- [调度](../../backend/src/modules/employees/application/scheduler.ts)管理审批、执行和回执。[MCP 适配器](../../backend/src/modules/employees/adapters/mcp.ts)依赖[连接服务](../../backend/src/modules/tools/registry.ts)。[停止](../../backend/src/modules/employees/domain/turns.ts)与[人工核对](../../backend/src/modules/employees/application/commands.ts)关联原调用。[回执校验](../../backend/src/modules/employees/domain/tool-audit.ts)接入[持久化恢复](../../backend/src/modules/employees/application/recovery.ts)。
- [明细处理](../../frontend/modules/employees/hooks/toolActivity.ts)按当前可见时间线整理[请求视图](../../frontend/modules/employees/views/ToolActivity.tsx)，核对[统计口径](../../docs/architecture/tool-desk.md)。

## 数据与接口

| 接口 | 平台约束 |
| --- | --- |
| `list(state, task)` | 最多 64 个可信提供方、64 项工具。拒绝冲突和保留名。只保留受检字段。内置默认版本 1，插件带清单版本，技能与 MCP 以定义摘要标识版本 |
| `execute` 和 `interact` | 对照本轮选择与现有定义，按最新权限校验。普通调用支持异步返回。协作只能同步写入临时工作树，成功后整体提交。旧通信接口第 4 个参数保留时间戳 |
| `contract` | `family` 说明来源，`version` 标识版本，`risk` 标识只读、指引、协作或外部动作，`approval` 表示是否逐次审批。由平台派生，工具输入无法覆盖 |
| `history[].audit` | 成功、失败、待批或拒绝使用平台代码。只增加契约字段、`code`、`bytes` 及 `truncated`。字节按成功返回观察的 UTF-8 长度计算。审批与结果按任务号和调用号合并。旧历史无该字段时不补造计量 |

SQLite 与 PostgreSQL 复用 `m72_state(scope)` 的事务快照与 `employee_work_status(space,id)` 的索引投影。审计随工作单读写、恢复和清除，未增加跨单检索、表、外键、索引或文件。原入口和状态摘要不返回工具正文。后台沿用版本命中和会话增量，完整读取时仍会解析公司工作快照。每单决策上限 24 轮。插件最多 24 项，包含前版的安装快照最多 500,000 码元。技能市场最多 32 项，各保留一份前版定义。升级后旧备份与旧客户端的处理见操作说明。

## 关键流程与设计取舍

1. 新安装的扩展默认无人，管理员选择员工。每单再次选择。换版清空员工授权和页面勾选。插件变更在本页、同源标签页触发同步。服务端只收当前选用的版本。浏览器离线时已提交工作必须在原服务核对。
2. 每次决策重建[目录](../../docs/architecture/tool-directory.md)。同一授权范围可因上轮结果而选择继续查证、征询同事、交付或求助。输入上限 24,000 字节。结果上限 30,000 个 UTF-16 码元，截断带标记。协作目录整体超限时拒绝使用残缺结构。
3. [外部调用](../../docs/architecture/tool-transport.md)逐次绑定员工、工作、配置、凭据、定义、参数和调用编号。服务端签名不进入模型或工作台。审批失效时拒绝执行并刷新预览。开始执行后最多等待 18 秒，单响应上限 256 KiB，最多四页，发现重名或参数结构变化就停止。取消时清理计时器、监听和迟到响应。
4. 已发送且结果未知时保持待核对。撤权先保存状态再取消在途传输，连同已结束项保留原记录。重启后不重发。模型费用仍由原值班账本逐轮记录。

## 异常与验证

内置文字工具通过 M69 现有授权和动态目录进入工作，参见[授权与回退](../069-m69/plan.md)。A125 按名称及版本核查只读操作，A126 复用本单勾选与撤权机制，A127 复用调用号和审计事件。模型收到的结果是本单观察，不能替代审批。

- A125 用[目录契约](../../tests/tool-directory.test.mjs)替换本地查找实现。通过[运行时](../../tests/tool-runtime.test.mjs)、[记忆](../../tests/memory-tools.test.mjs)、[经验](../../tests/experience-runtime.test.mjs)、[返工](../../tests/rework-tools.test.mjs)和[邀请](../../tests/invitation-runtime.test.mjs)验证按状态裁剪。参见[受控模型边界](../../docs/architecture/tool-runtime.md)。
- A126 用[插件安装](../../tests/tool-install.test.mjs)、[定义换版](../../tests/tool-revisions.test.mjs)、[入口授权](../../tests/entry-consent.test.mjs)和[团队工作单](../../tests/entry-team.test.mjs)验证旧档、回退、停用与同一会话。
- A127 用[传输](../../tests/tool-transport.test.mjs)、[工作台](../../tests/tool-desk.test.mjs)与[双库路径](../../tests/postgres.test.mjs)验证过期、审批、异常、核对及重启。实际供应商与长时负载另验。

## 本机复验

工具审批后等待外部回执时，接管仅展示未决调用，已结算模型记录和用量不变。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 工具参数上限与读取工具的后续扩展

员工工具调用的参数上限（24,000 字节）原在调度器、工具契约和参数校验三处各写一次，现由员工领域的 `maxToolArgumentBytes` 与 `withinArgumentBudget` 提供。[工具网关](../../backend/src/modules/tools/registry.ts)守的是 HTTP 工具入口，属于另一道边界，保留自己的上限。

团队工具（协作、分工、等待、异议）仍跳过目录的 schema 校验，由各自的执行代码对照暂存的工作树核对版本、收件人和回执。schema 只用来提示模型参数形状，不承担授权判定，所以两处约束并存是有意的，见[工具目录](../../docs/architecture/tool-directory.md)。

记忆、知识、经验和旧稿这四个读取工具的列出与执行已走统一工具目录，但它们在每轮决策前要按当前授权重新读取正文、发送前再复核一次，这一步仍由[模型适配](../../backend/src/modules/employees/adapters/models.ts)和[单轮决策](../../backend/src/modules/employees/application/plan-turn.ts)按工具名分别处理。插件和 MCP 目前提供不了这类"回执式"工具。后续若有插件需要，在工具端口上增加"决策前读取"和"发送前复核"两个可选钩子，把这四处改为通过钩子注册；改动会经过记忆与知识的隐私校验路径，需要单独评审和验收。

### 员工后台勾选插件后被立即重置

3c427da 让员工后台在换负责人、换成员或开新单时，把插件选择重置为长期授权的默认值；判断"开新单"用的是工单编号。而员工后台为保证幂等，任何编辑都会换一个新编号，勾选插件本身也算编辑，于是刚勾上就被重置，员工后台实际上选不了插件。现改为单独计数"开新单"：只在提交成功和开始续办时加一，编辑仍会换编号但不再触发重置。原入口授权页的重置不依赖工单编号，不受影响。复验：`tool-desk`（修复前 3/4，上游 aea1b96 相同）、`harness`、`company-grants`、`entry-consent` 以及员工后台各界面用例各自单独运行。
