# M69 统一插件与工具 · 技术设计

## 职责与边界

将本单获准的插件、技能和 MCP 工具动态提供给员工。授权限定到具体工具定义和执行人。内置查找只访问当前任务材料，技能按需读取，外部 MCP 每次执行都要单独确认。
[授权工具](../../backend/src/modules/employees/application/grant-tools.ts)在派发和回执时核对授权。[模块装配](../../backend/src/modules/employees/tool-runtime.ts)注入具体执行器，[票据](../../backend/src/modules/tools/preview-tickets.ts)按审批绑定消费。

## 入口与依赖

[importedGrants](../../frontend/modules/employees/hooks/harnessClient.ts) 汇集 M14 技能和 MCP 安装项，以及 M55 已启用且允许转交结果的插件。M68 通过 [runtime.ts](../../backend/src/modules/employees/runtime.ts) 按根单装配目录，M71 仅看到当前员工可用的工具说明。

## 数据与接口

[tools.ts](../../backend/src/modules/employees/application/tools.ts) 的 `validateGrants` 检查授权编号、种类、定义和员工列表。`grantedToolName` 在工具名中加入定义摘要，`grantedTools` 按员工过滤。`validateToolArguments` 只接受可在本机校验的参数结构，限制深度、字段和字节数。

实现分层见[schema.ts](../../backend/src/modules/employees/domain/schema.ts)、[mcp.ts](../../backend/src/modules/employees/adapters/mcp.ts)、[m55-sdk.mjs](../../shared/plugins/m55-sdk.mjs)。

## 关键流程与设计取舍

`previewTool` 核对连接配置并返回调用目的地。`executeTool` 分派本地插件、技能和工具，MCP 经 [registry.ts](../../backend/src/modules/tools/registry.ts) 准备后再执行。每次发出请求前重查授权、任务归属和参数，防止目录查询期间撤权后继续调用。

## 异常与验证

### A88 内置文字工具按单授权

技能市场与员工服务共用[文字处理函数和白名单](../../shared/domain/tools/skills.ts)，通过[共享执行包](../../shared/application/execution.ts)和[装配层](../../backend/src/modules/employees/tool-runtime.ts)注入。允许会议行动清单、文档脱敏和表格排版。网页正文依赖浏览器文档，仍只支持手动使用。导入的 Skill 仍只提供指引。

安装名单按公司、在职员工和岗位权限过滤。派工页默认不勾选，用户按人选择后随工作单提交 `local` 授权。定义须与服务白名单完全一致，会议清单需额外具备私聊摘录权限。用现有 `builtin` 只读契约向模型展示带摘要的稳定名。若无参数，只处理本单附带原文。未附资料时必须显式传入 `text`。只允许工作目标或资料中的连续原句，最多 6,000 字符并受统一参数字节上限约束。授权不强制调用。执行前复查员工、任务授权、工具定义和归属，结果与错误沿用原单的工具审计。撤权按现有权限收窄流程同步，离线时须回到服务核对。

工作单沿用原快照，不新增表、索引或跨单读取。先升级服务再更新前端。旧服务会拒绝新授权类型，回退前停止相关未完成工作并核对回执；不可通过移除授权重发原单。验证见[目录与撤权](../../tests/m69.test.mjs)、[派工页面](../../tests/entry-consent.test.mjs)、[完整循环](../../tests/tool-runtime.test.mjs)。

版本变更使旧工具名失效，撤权使旧确认失效。[m69.test.mjs](../../tests/m69.test.mjs) 使用实际插件和 M32 回环服务，确认前无工具请求，批准后仅调用一次。生产连接器另验。

## 跨层回归

- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)

## 0.79.0 工具传输资源回收

[接入层](../../backend/src/modules/tools/registry.ts)在异常类型、超限、MCP 会话无效及取消时主动舍弃响应，及时释放锁、计时器和监听器。保留一次性授权与外部结果不明时的核对要求。见[补丁记录](../../docs/architecture/tool-stream-cleanup.md)和[异常流测试](../../tests/tool-stream-cleanup.test.mjs)。

## 个人经验与决策循环

[工具目录](../../backend/src/modules/employees/application/tool-directory.ts)按工作状态注册工具，重名即拒绝，执行前再次解析。协作、MCP 和经验分别沿用对应审批及执行路径。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

状态与来源均不增加能力。只对明确的无副作用内置读取识别重复结果，插件和 MCP 仍走按次检查。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/application/loop-state.ts)与[复验用例](../../tests/work-loop.test.mjs)。

## 按行核算合计

内置工具新增 `sum_lines`：员工选 2 至 24 个行号，平台把这些行里同单位的非负整数相加，返回"第 a、b 行合计 N 单位"。每行只能有一个整数；小数、带符号或范围的数字、日期、已有的合计行，以及单位不一致的行都会拒绝，不会被静默跳过。合计来自[确定性规则](../../backend/src/modules/employees/domain/line-sum.ts)，模型只负责选行，避免模型自己算错。规则移植自 M48 页面决策的"核算合计"，去掉了与开放日余位、动态浏览器表格的耦合；这是退役 M48 的前置能力。重复以同样行号核算计入无进展保护。复验：`m69`（新增核算用例）、`tool-directory`、`m68`、`runtime-harness`、`work-loop`、`tool-runtime`、`harness`、`m71`、`evaluation-office`、`evaluation-integration`、`evaluation-service`、`route-evaluation`、`parallel-planner`、`experience-tools`、`memory-tools` 各自单独运行。

### 单次工具查询

按姓名检索本单可用工具，返回扩展编号和是否自动选用。员工能力概览用于查看常用配置，不能凭概览推断本单实际有效的授权。查询不更改安装状态和长期权限。线上验收在临时公司通过对话安装并单独授权，核对扩展编号和自动选用值，不能把安装回执记作授权查询结果。

## 按单核对工具

公司助手给出已授权的扩展名称、完整编号和持续选用状态。草稿内选用的工具要同时匹配员工与完整编号。发现不符时把拒绝原因交给当前决策回合，确认前仍再次核对。按单撤权需查原单实际授权，回执须同时证明根单已停且目标授权消失。授权变化不迁移旧工单。
