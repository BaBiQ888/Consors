# M83 员工工具目录与提供方契约

[运行时装配](../../backend/src/modules/employees/runtime.ts) · [目录](../../backend/src/modules/employees/application/tool-directory.ts) · [领域规则](../../backend/src/modules/employees/domain/tool-contract.ts) · [替换测试](../../tests/tool-directory.test.mjs)

员工每轮根据工作目标、当前观察和可用工具选择下一步。目录只负责判断“当前可以做什么”。工作单授权、记忆归属、审批、预算和回执仍由各自的服务检查。受邀员工接受前使用单独的消息目录，只能回应邀请或求助。技能正文与工具返回均为低信任资料，不能登记新工具或扩大权限。

## 工具怎样进入目录

进程内仅注册可信平台适配器。每个提供方同步实现 `list(state, task)`，只返回当前本人、当前工作可用的定义。运行时按需选择提供方。安装的插件是受限数据，技能是文本，MCP 通过适配器通信。它们拿不到公司快照、内部连接或可执行回调。这个接口只供平台内部使用。

每项以 `name` 标识，带有原分派类型 `kind`、`description`、`parameters` 和由平台生成的 `contract`。其中 `family` 区分业务用途，`version` 标识定义版本，`risk` 表示行为，`approval` 表示调用时是否还需要逐次确认。所有工具均须先满足本单授权。

| 工具族 | 风险 | 调用确认 | 版本与执行范围 |
| --- | --- | --- | --- |
| builtin | read | none | 平台定义，查找或读取本单原文 |
| plugin | read | none | 使用安装包版本，M55 仅在授权原文上运行本地文本处理 |
| skill | guidance | none | 定义摘要，只允许无参读取工作指引 |
| mcp | external | each | 定义摘要，逐次确认本次调用、参数和连接 |
| memory、rework | read | none | 平台定义，按已授权的本人记忆或上版交稿读取 |
| experience | read 或 collaboration | none | 读取经验属于 read，提议归 collaboration，需用户另行确认才会保存为经验 |
| team | read 或 collaboration | none | 查看员工名册和本单工作摘要属于 read，发出请求或回应属于 collaboration |

内置定义默认版本为 `1`。版本为 1 至 64 个 ASCII 字符，以字母或数字开头，其余可包含字母、数字、点、下划线、加号和连字符。[M69](../../backend/src/modules/employees/application/tools.ts)为插件、技能和 MCP 的工具名加入定义摘要，技能和 MCP 的版本为 `def-` 加摘要。平台按 `validToolVersion` 和 `toolRisk` 生成条目并复核[用量记录](../../backend/src/modules/employees/domain/tool-audit.ts)。旧平台内置提供方只声明名称和类型时按无参处理。

## 每次调用都要复查

1. 发现时按任务重新列出工具。相同名称、保留名、错误类型或超限会使整个目录不可用。只复制公开字段，重新解析参数定义并移除默认值、示例和外部模式标识。提供方之后修改声明不会改变该轮快照。
2. 执行时重新解析当前目录，与调度器传入的 `options.expected` 对照。权限、版本、风险、说明或参数有变化都不能继续使用先前的决定。外部动作必须持有调度器校验后的本次 `options.approved`。调用参数里的同名字段无权批准。审批签名、在途撤权及未知回执由[运行时](../../backend/src/modules/employees/application/scheduler.ts)和传输层负责。
3. `execute(state, task, call, options)` 可返回字符串或 Promise。普通工具使用[受限参数规则](../../backend/src/modules/employees/domain/schema.ts)。团队动作使用同步 `interact`，在暂存的工作树内校验收件人、参数及版本，连同回复一次提交。调用路径不可互换。异步团队回执无法提交。
4. 在调用前和取回结果时检查取消信号。调度器按工作修订、调用编号与授权复核回执后才进入下一轮。外部请求发出后结果不明，转人工核账，禁止自动重发。

## 上限和失败语义

目录最多 64 个提供方，合计最多 64 项工具。每单实际外部授权仍受原有 16 项上限约束。工具说明最多 1,024 个 UTF-16 码元，序列化参数定义最多 6,000 码元，调用参数上限 24,000 字节。目录按轮构造并释放，只保留装配时的提供方引用。没有跨员工缓存、额外计时器、数据库表或存储文件。

结果采用非空文本，最多 30,000 个 UTF-16 码元。超出时保留完整字符并追加“…〔工具结果已截断〕”提示，提示包含在上限内。只有平台实际截断时才调用 `onTruncate`，避免把原文中的相似字样记成截断。超大的协作结果会直接失败，避免把不完整的名册当成 JSON 使用。成功用量统计本次返回观察的 UTF-8 字节数。传输响应体、后续模型上下文和供应商计费各有独立边界。

| 错误码 | 平台处理 |
| --- | --- |
| TOOL_CONFLICT、TOOL_INVALID、TOOL_LIMIT | 拒绝冲突、无效或超限的目录和提供方声明 |
| TOOL_UNAVAILABLE、TOOL_ARGUMENTS、TOOL_APPROVAL | 阻止过期、越权、错误参数或缺少本次确认的操作 |
| TOOL_OUTPUT、TOOL_ABORTED | 丢弃无效结果或取消后到达的回复 |
| TOOL_FAILED | 统一处理未知错误，仅返回平台文案，不转发提供方异常正文 |

## 替换与回退

执行 `make test FILE=tests/tool-directory.test.mjs`。同一组查找用例分别接入原 M69 实现和同步替代实现，检查参数、本人授权和撤权。其余用例覆盖重名、同名变版、可变参数快照、技能约束、审批、主动取消、协作事务、输出截断及异常脱敏。实际调度和传输另见[集成用例](tool-runtime.md)。更换提供方前先复验相同契约。降级前停止服务并核清所有未决外部请求，恢复对应前后端和匹配备份，重新核对工具授权。
