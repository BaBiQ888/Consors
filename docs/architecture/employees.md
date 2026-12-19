# 员工工作单、长期会话与工具调用

[运行时需求](../M68.md) · [工具授权](../M69.md) · [同事通信](../M70.md) · [单步决策](../M71.md) · [重启恢复](../M72.md) · [多人并行复核](../M73.md) · [自主协商](../M74.md) · [个人经验](../M75.md) · [工作状态](../M76.md)

## 场景与边界

编辑同时接到两份工作，一份等待工具，另一份请同事复核。两单复用编辑会话和用户确认过的偏好，资料、工具授权、同事答复及预算按根工作单隔离。复核人用自己的会话处理请求。客户端身份、公司、员工三者相同才复用会话。M68–M76 管理本机自主工作单。私聊、会议、项目返工和自主工作使用[同一员工调度器](unified-sessions.md)。[会话界面](session-ui.md)只按当前员工查询摘要。独立同步站不执行本机工作。

## 多人复核

[工作台](parallel-desk.md)负责授权、展示每个问题和进度。[规划器](parallel-planner.md)为本地演练分配原文行号，为模型提供可选工具。[通信服务](parallel-messages.md)检查整组权限并按调用和员工核对回信。[存储适配器](../../backend/src/modules/employees/adapters/review-sources.ts)保存长原文引用，恢复时核对归属。见 [M73 的资源与异常设计](../../specs/073-m73/plan.md)。

## 分歧和改派

[工作台](negotiation-desk.md)按版本列出分工与旧意见。[负责人](negotiation-planner.md)根据各分项的最新反馈决定是否改派。[通信协议](negotiation-protocol.md)只给调整项创建子单，所有员工沿用原有执行队列。[记录校验](../../backend/src/modules/employees/application/plan-journal.ts)在交付和恢复时核对分项状态。见 [M74 设计](../../specs/074-m74/plan.md)。

## 个人经验与平台边界

[M75](../../specs/075-m75/plan.md) 从已交付工作中确认每位员工的方法。派工时逐人授权，员工自主决定是否调用工具。看板分开显示获准人员和实际调用，只有独立的个人经验清单返回已确认的方法。连续三次相同工具错误会暂停并提示求助。框架依赖隔离在[模型适配器](decision-adapters.md)和[短任务驱动](pi-boundary.md)。[跨入口核查](autonomy-review.md)列出仍按脚本、单次授权或页面内状态运行的入口。

[M76](../../specs/076-m76/plan.md) 从值班回执与自主工作单生成分页摘要。筛选、修订及游标都绑定当前空间。旧入口可发起[独立草稿](work-transfer.md)，来源不赋予新权利。模型的[每轮状态](work-loop.md)只含自己的轮次、共享余量、观察类型和适用的回复统计。平台负责隔离、核算、停用与无进展保护。

## 分层与写入归属

| 位置 | 职责与主要接口 | 依赖边界 |
| --- | --- | --- |
| [服务启动](../../backend/src/bootstrap/services.ts) | 持有共享连接和[员工调度器](../../backend/src/modules/employees/application/sessions.ts)，注入工作单和普通值班服务 | 先结束工作，再关闭队列与数据库 |
| [会话存储](../../backend/src/modules/employees/adapters/sessions.ts) | 管理员工摘要、发言去重、看板修订与条件查询 | 隔离空间，员工表不保存对话与票据 |
| [组装入口](../../backend/src/modules/employees/runtime.ts) | 创建存储、预算适配、工具集和调度器。恢复排队工作，向网关提供 request 与 close | 此处连接具体实现，测试可替换模型请求和持久层 |
| [工作单命令](../../backend/src/modules/employees/application/commands.ts) | 校验客户端与公司，处理提交、偏好、撤权、确认、核账和清除 | 同一命令只采用当前客户端、公司对应的快照。展示数据由[读取适配器](../../backend/src/modules/employees/adapters/board.ts)裁剪 |
| [准入规则](../../backend/src/modules/employees/domain/orders.ts) | 计算工作单指纹，核对成员、模型目的地、授权和已有偏好 | 检查完整后才写快照，不执行工具，不发送模型请求 |
| [调度器](../../backend/src/modules/employees/application/scheduler.ts) | 选出可以决策的员工，分派模型动作、协作和工具调用 | 依赖同步快照、异步决策与工具端口。由[异步调用管理](../../backend/src/modules/employees/application/calls.ts)负责先存后发、取消和回执核验 |
| [会话与轮次](../../backend/src/modules/employees/domain/turns.ts) | 统一能力判断、授权摘要、员工占用、轮次分配、停单与回执待核对状态 | 仅处理传入的状态，禁止访问数据库和网络 |
| [工具目录](../../backend/src/modules/employees/application/tools.ts) | 按员工过滤能力、解析技能、执行插件，按[参数规则](../../backend/src/modules/employees/domain/schema.ts)检查工具参数 | [MCP 适配](../../backend/src/modules/employees/adapters/mcp.ts)连接获准的本机工具网关，在每次 RPC 前重新核对工作单和授权 |
| [同事协作](../../backend/src/modules/employees/application/messages.ts) | 限制收件范围、委派层数和重复消息，原子提交收发记录 | 只读本单成员和能力，子单不继承发件人的会话、插件权限和历史 |
| [决策策略](../../backend/src/modules/employees/application/planner.ts) | 生成只含当前任务记录的上下文和工具目录，采用[决策校验](../../backend/src/modules/employees/domain/decision.ts)解析单步回复。[本地演练](../../backend/src/modules/employees/domain/rehearsal.ts)只读取受控观察记录 | [模型计费适配](../../backend/src/modules/employees/adapters/models.ts)核验接收地址、注入偏好、在发送前预留预算，完成后按调用编号结算 |
| [快照与恢复](../../backend/src/modules/employees/application/recovery.ts) | 约束会话唯一、用量去重、重启后区分可重排和待核账状态 | [SQLite 适配](../../backend/src/modules/employees/adapters/sqlite.ts)独占文件，启动恢复跨空间统一提交，任一空间损坏时全部回滚 |

## 调用路径

```mermaid
flowchart TD
    A["本机服务"] --> B["工作单命令"]
    B --> C["准入与授权"]
    B --> D["员工调度器"]
    B --> E["工作单快照"]
    D --> F["占用员工决策时段"]
    F --> G["本地演练或模型决策"]
    G --> H{"本轮动作"}
    H --> I["工具与逐次确认"]
    H --> J["同事消息与子任务"]
    H --> K["交付或求助"]
    I --> L["重新核对权限与回执"]
    J --> E
    K --> E
    L --> E
    E --> M["本机 SQLite"]
    E -->|"有工作待处理"| D
```

本机服务在[组装入口](../../backend/src/modules/employees/runtime.ts)注入快照仓库与执行端口。应用层不创建 SQLite 连接。领域规则只处理传入数据，不读取网络、数据库或用户设置。实际请求路径由网关负责，下面的流程从工作单命令开始。

## 一份工作如何执行

1. 提交时保存工作单指纹和模型路由摘要。相同编号与相同内容的重试只返回已有状态。正在参与工作的员工不能被另一份提交更改配置。
2. 以员工为单位排队。模型决定未返回前，同一员工的其他单等待。发起工具调用或等待同事后，其他单有机会进入决策。每轮消耗根单共享额度，先保存会话与调用编号再执行。
3. 决策仅能选一个获准动作。调用工具前重新读取本单能力。插件在本机处理获准原文，技能按需读取。MCP 必须逐次确认员工、任务、参数和接收方。开始执行后若授权、资料或调用发生变化，停止后续外部请求。
4. 提交协作时，在同一个快照记录发件人与收件人。子任务完成后必须匹配原单、父子关系和消息编号才唤醒父任务。不同单的逆序回执按各自编号合并。
5. 回执写入前重新读取最新快照，核对任务、员工、阶段和调用编号。工作单用量按本轮回执去重。公司额度由独立的值班账本管理。核账不能撤销已发生的远端操作。

## 故障与恢复

- 单次撤权、权限同步、人工核对都应把涉及的任务树变更一起保存。持久化成功后再取消在途请求，避免授权已撤但工作仍可重排。撤权后不补发外部操作。
- 停单或撤权保存失败时，暂停当前进程内的员工后台并取消在途请求。失败的变更没有写入，旧快照仍然有效。恢复服务前需核对磁盘、授权、账单和尚未派发的工作。
- 账本登记失败时不发送。已登记的模型请求即使连接中断也视为可能计费。结算写入失败时停在待核对状态，不猜测成功或再结算。
- SQLite 快照沿用原表、客户端作用域、成员和调用标识。已批准的外部调用在中断后转为待核对，纯本地工作按剩余额度重新排队。返回旧版本前应停服务、保留整套数据库备份，不允许两进程同时持有一个文件。
- UI 可接收员工名称和交付记录，不能获取服务凭证、内部路由摘要或完整的授权对象。撤权无法收回此前已送达的内容。

## 验证

从源码根目录运行以下回归。使用临时 SQLite、受控模型和本机回环工具服务，不连接真实模型或商业 MCP 服务。

```sh
node --test --test-concurrency=1 tests/employee-layers.test.mjs
node scripts/check-harness.mjs
```

[跨层回归](../../tests/employee-layers.test.mjs)检查停单的持久化顺序、异常结算、外发前撤权和并行员工的回执隔离。真实供应商费用与自由选人质量仍需单独复验。
