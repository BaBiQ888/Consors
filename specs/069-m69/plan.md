# M69 统一插件与工具 · 技术设计

## 职责与边界

将本单获准的插件、技能和 MCP 工具动态提供给员工。授权限定到具体工具定义和执行人。内置查找只访问当前任务材料，技能按需读取，外部 MCP 每次执行都要单独确认。
[授权工具](../../backend/src/modules/employees/application/grant-tools.ts)在派发和回执时核对授权。[模块装配](../../backend/src/modules/employees/tool-runtime.ts)注入具体执行器，[票据](../../backend/src/modules/tools/preview-tickets.ts)按审批绑定消费。

## 入口与依赖

[imported69](../../frontend/modules/employees/hooks/harnessClient.ts) 汇集 M14 技能和 MCP 安装项，以及 M55 已启用且允许转交结果的插件。M68 通过 [runtime.ts](../../backend/src/modules/employees/runtime.ts) 按根单装配目录，M71 仅看到当前员工可用的工具说明。

## 数据与接口

[tools.ts](../../backend/src/modules/employees/application/tools.ts) 的 `validateGrants69` 检查授权编号、种类、定义和员工列表。`toolName69` 在工具名中加入定义摘要，`tools69` 按员工过滤。`validateArgs69` 只接受可在本机校验的参数结构，限制深度、字段和字节数。

实现分层见[schema.ts](../../backend/src/modules/employees/domain/schema.ts)、[mcp.ts](../../backend/src/modules/employees/adapters/mcp.ts)、[m55-sdk.mjs](../../shared/plugins/m55-sdk.mjs)。

## 关键流程与设计取舍

`preview69` 核对连接配置并返回调用目的地。`execute69` 分派本地插件、技能和工具，MCP 经 [registry.ts](../../backend/src/modules/tools/registry.ts) 准备后再执行。每次发出请求前重查授权、任务归属和参数，防止目录查询期间撤权后继续调用。

## 异常与验证

版本变更使旧工具名失效，撤权使旧确认失效。[m69.test.mjs](../../tests/m69.test.mjs) 使用实际插件和 M32 回环服务，确认前无工具请求，批准后仅调用一次。生产连接器另验。

## 跨层回归

- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)

## 0.79.0 工具传输资源回收

[接入层](../../backend/src/modules/tools/registry.ts)在异常类型、超限、MCP 会话无效及取消时主动舍弃响应，及时释放锁、计时器和监听器。保留一次性授权与外部结果不明时的核对要求。见[补丁记录](../../docs/architecture/tool-stream-cleanup.md)和[异常流测试](../../tests/tool-stream-cleanup.test.mjs)。

## 个人经验与决策循环

[工具目录](../../backend/src/modules/employees/application/tool-directory.ts)按工作状态注册工具，重名即拒绝，执行前再次解析。协作、MCP 和经验分别沿用对应审批及执行路径。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

状态与来源均不增加能力。只对明确的无副作用内置读取识别重复结果，插件和 MCP 仍走按次检查。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/application/loop-state.ts)与[复验用例](../../tests/work-loop.test.mjs)。
