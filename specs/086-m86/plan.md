# M86 开放平台与 SDK

[需求](spec.md) · [使用与回退](../../docs/M86.md) · [兼容矩阵与示例](../../docs/guides/sdk.md) · [验收范围](../../docs/acceptance/M86-M86.md)

## 职责与边界

本机应用向一名获准的员工发出目标并跟踪本单。调用方确认材料、轮数、补证、取消和交稿版本。平台继续负责身份、额度、持久化、工具权限和执行结果。只有员工依据当前工作观察选择行动。SDK 不持有决策循环，也不增加会话。应用凭据代表获准范围，应用自身须识别用户并取得真实确认，协议中的 `approved` 字段无法证明本人在场。
[HTTP 控制器](../../backend/src/http/handler.ts)按入口验证来源和凭据。[应用端口](../../backend/src/application/gateway-ports.ts)限定可用服务。开放工作命令按操作区分授权与输入，保留 v1 字段、错误码和幂等语义。

## 入口与依赖

- [启动配置](../../backend/src/bootstrap/services.ts)读取管理员授权。[路径](../../shared/contracts/api.ts)、[路由](../../backend/src/http/routes.ts)与[请求处理](../../backend/src/http/handler.ts)划分机器调用和页面访问。[应用层](../../backend/src/application/open-work.ts)验证作用域与逐操作字段，按[接口约定](../../docs/architecture/open-api.md)收窄错误。
- [员工入口](../../backend/src/modules/employees/application/open-work.ts)由[运行时](../../backend/src/modules/employees/runtime.ts)组装，复用[工作单命令](../../backend/src/modules/employees/application/commands.ts)、[会话](../../backend/src/modules/employees/application/sessions.ts)、[工具目录](../../backend/src/modules/employees/application/tool-directory.ts)及[调度器](../../backend/src/modules/employees/application/scheduler.ts)。PostgreSQL 模式通过[后台代理](../../backend/src/bootstrap/postgres-services.ts)委派给同一员工服务。
- [独立示例](../../examples/open-work.mjs)只需[Node SDK](../../sdk/consors.mjs)。[客户端适配](../../docs/architecture/sdk.md)隔离传输、超时、响应和日志。切换服务端模型时保留 v1 契约，已授权工作仍受原路由约束。

## 数据与接口

本机 `POST /api/v1/work` 接收带版本和操作名的 JSON。一个应用凭据在服务端绑定客户端、公司和员工。应用只能访问此范围内通过本入口提交的工作。服务端由客户端、公司、应用、员工与外部编号计算内部工作编号。[派单校验](../../backend/src/modules/employees/domain/orders.ts)为外部根单保留编号范围。只有服务端标注 `openVersion: 1` 的对应根单可供该应用访问，旧库中同名的普通任务不开放。令牌不参与编号，轮换凭据时保留原绑定。不得把同一绑定重新分配给无权查看原单的应用。

| 操作 | 校验和返回 |
| --- | --- |
| `capabilities` | 先核对应用、员工编号与操作集合。操作名称只代表接口能力，具体动作仍需检查当前状态 |
| `submit` | 目标最多 1,200 字符，材料最多 12,000 字符，1 至 24 轮。相同提交复用平台工作单，原编号改写内容时拒绝 |
| `status` | 仅返回本单。原阶段 `phase` 与[统一状态](../../backend/src/modules/employees/domain/work-status.ts)的 `state`、`step`、`reason`、`next`、`progress` 一起提供。按需附等待信息或成果。版本一致时只回编号、版本与未变化标记 |
| `evidence` | [唤醒队列](../../backend/src/modules/employees/application/wake-queue.ts)按等待版本、修订、事件编号核对最多 1,200 字符的新证据，不接受过期或冲突材料 |
| `cancel` | 明确停止当前工作。网络中断只影响请求，不推断外部调用是否生效 |
| `accept` | [交付验收](../../backend/src/modules/employees/domain/delivery-review.ts)核对稿件版本、审核状态和未决回执。此操作不能替代工具审批 |

## 关键流程与设计取舍

1. 同一客户端、公司和员工共用长期会话，同人串行决策，不同员工可并行。v1 没有单独确认已有员工偏好的字段，非空偏好阻止新单进入。此时返回原员工入口核对并授权，不能由外部应用覆盖偏好。授权范围不含其他工作原文、委派对象或外部插件。平台按本步权限提供工具。员工等待证据时释放执行位，收到有效补证后在原单重判，可交付或求助。调用方无法指定模型下一步。
2. SDK 按修订轮询最新投影，重连携带已处理的 `ifRevision`。工作快照版本、补证修订和交稿版本分别使用。放弃逐事件存档，避免为每个读者长期保留连接和队列，代价是轮询间的变化可能合并。工作历史和调用对账仍在平台。
3. 服务端只缓存最近一次状态读取的内部编号、空间版本与对外版本摘要。条件命中跳过工作树读取，未命中需还原受限空间快照。多单交替查询会增加读取成本。沿用[员工库 v2](../085-m85/plan.md)的主外键、索引、正文回收及空间上限，每空间最多保留 32 份根单、8 份活跃根单。无新表、文件、常驻订阅或费用账本。
4. 请求上限 64 KiB。PostgreSQL 代理限制在途请求 32 个、参数总量 32 MiB，取消后等后台回执再释放额度。SDK 限制响应 256 KiB，单请求默认超时 10 秒。每次订阅串行查询，默认间隔 1 秒、最多 60 次，可调至 100 毫秒至 60 秒和 1 至 3,600 次。调用方负责并发预算，观察结束应退出迭代或主动中止。

## 异常与验证

未配置时原页面与独立同步站保持原边界。版本或字段不兼容时先核对能力，禁止回退到有更大权限的页面接口。写入响应丢失时先查询原编号，过期版本需重新取得用户决定，SDK 不自动重试。外部结果不明时在平台核对。停用入口和降级前按[回退说明](../../docs/M86.md)处理存量工作。

- A134 核验[接口授权](../../tests/open-api.test.mjs)、[路由](../../tests/gateway-layers.test.mjs)与[架构边界](../../tests/architecture.test.mjs)。
- A135 通过[员工接口专项](../../tests/open-work.test.mjs)和[本机员工联调](../../tests/sdk-integration.test.mjs)比较应用和员工后台的会话、额度、补证、交付及隔离。
- A136 通过[SDK 专项](../../tests/sdk.test.mjs)及独立示例检查客户端资源、日志、断线和模型替换。受控模型只验证契约与执行路径，真实服务效果、生产负载及外部分发另行评估。
