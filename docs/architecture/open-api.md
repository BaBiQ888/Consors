# M86 本机开放工作接口 v1

本文保留 v1 契约。多应用分权、独立轮换和审计请参阅 [SDK 2.0 与迁移](../M100.md)。

[模块计划](../../specs/086-m86/plan.md) · [SDK 接入](../guides/sdk.md) · [验收范围](../acceptance/M86-M86.md)

## 信任范围与部署

使用本机 API 或工作室进程的 `POST /api/v1/work`。仅接收管理员授权的本机应用请求。独立同步站和网页代理均不提供此入口。拥有宿主机权限、原页面凭据或原工作区资料的程序仍处于受信范围，不能把本机服务直接发布到公网。

[启动配置](../../backend/src/bootstrap/services.ts)读取最多 16 KiB 的 `CONSORS_OPEN_WORK` JSON，缺省关闭，格式错误拒绝启动。每进程绑定一个应用和一名员工。配置只允许以下字段。

| 字段 | 约束 |
| --- | --- |
| token | 独立随机 32 字节，用 64 个小写十六进制字符表示。不能复用页面令牌、模型密钥或客户端标识 |
| app、company | 1–64 个英文字母、数字、下划线或短横线。换应用即换工单范围 |
| client | 48 个小写十六进制字符。与既有客户端保持一致才能共用该公司的员工会话 |
| employee | 仅 id、name、role、profile。id 同 app 格式，名称和岗位各限 60 个 UTF-16 码元。沿用平台档案验证，profile.tools 需有 draft_markdown，profile.model 取空串或默认模型名 |

管理员需先核对员工、模型接收地址和费用额度。变更授权时先在员工后台核对旧单并按需停止，在受保护配置中轮换令牌，重启进程。仅换令牌保留应用范围。撤掉配置、重启会关闭入口，仍需在平台跟踪已受理的工作和未结回执。

[网关](../../backend/src/http/handler.ts)检查 Host、路径、JSON 类型与独立的 `Authorization: Bearer <token>`，拒绝混用 Origin、X-Consors 或 Sec-Fetch-Site。原始令牌不会进入会话页面、工单或员工服务。启动入口在解析绑定后清除该环境项，网关保留摘要并做定长比较。PostgreSQL 进程只接收任务需要的身份范围及命令，不接收机器凭据。服务端无原始请求或业务异常日志。排查时只记操作名、HTTP 状态和固定错误码，勿记录凭据、目标、证据、模型回复与交稿。

## 命令与状态

[输入适配器](../../backend/src/application/open-work.ts)只接受 `{version:1,op,...}` 且不接受多余字段。请求最多 64 KiB，使用 UTF-8 JSON。下表列出其余字段。除能力发现和读取外，每条命令均须额外带 `approved:true`。应用需先展示工作范围并获得用户确认，平台校验该声明，无法通过此布尔值独立证明用户实际操作。所有 id、eventId、wakeVersion 与 app 格式一致。

| op | 字段 | 行为 |
| --- | --- | --- |
| capabilities | 无 | 返回 operations、app 和 owner，客户端先核对身份及所需操作 |
| submit | id、goal、source、limit | 目标 1–1200、资料 0–12000 个 UTF-16 码元，决策上限 1–24。复用原编号和参数可核对受理结果 |
| status | id、可选 ifRevision | 读取授权根单的当前投影。版本未变仅返回 id、revision、unchanged:true |
| evidence | id、wakeVersion、revision、eventId、text | 从当前 wake 取 version 和非负整数 revision，证据限 1–1200 个 UTF-16 码元。仅向指定等待补充，禁止改写同一事件 |
| cancel | id | 请求停止该工作。仍需核对已发送调用的最终结果 |
| accept | id、deliveryVersion | 按交稿版本人工验收，不能批准工具、调用模型或替代账务核对 |

成功返回 `{version:1,receipt}`。写入回执的 accepted 表示命令受理，状态卡片上的 accepted 表示交稿已验收。ifRevision、状态 revision 与 deliveryVersion 为 64 位小写十六进制摘要。等待中的 wake.revision 是独立的整数，不能用状态摘要替代。

[员工服务](../../backend/src/modules/employees/application/open-work.ts)按客户端、公司、应用、员工和外部编号定位工作，使用既有会话、额度、调度、工具目录、补料及验收机制。客户端不传模型地址、同事、任意工具授权或原始员工命令。工作所需行动由员工依据当前观察选择。状态仅含公开阶段、进度、下一步和可用的等待或交稿信息。模型可能在结果中引用材料，接收方仍须按原授权处理。

订阅采用有界条件轮询，重连用同一 id 和最后处理完成的状态摘要。只保证看到当前快照，可能跳过中间状态。服务端不维持订阅连接或事件队列。命中最近一次查询的范围、库版本和摘要时可直接复用短回执，未命中时按 M85 的有界公司快照重算投影。并发请求共享本机监听器 32 个处理位置和 64 MiB 请求预算。取消 HTTP 请求只结束本次传输，停止工作需单独提交 cancel。

## 故障与兼容

[错误映射](../../backend/src/http/open-errors.ts)返回 `{code,error}`，避免返回底层堆栈、驱动错误或请求值。

| HTTP | code | 客户端操作 |
| --- | --- | --- |
| 400 | INVALID_REQUEST | 核对字段、版本、确认标记与输入上限 |
| 403 | FORBIDDEN | 重新核对应用令牌、来源头与授权，禁止降级调用页面接口 |
| 404 | NOT_FOUND | 核对接口是否启用和本应用的工作编号 |
| 409 | CONFLICT | 重读当前工作，核对编号、证据或交稿版本 |
| 413 | TOO_LARGE | 缩短请求，按实际 UTF-8 字节检查 |
| 503 | UNAVAILABLE | 与断线、超时相同，先查询原工作并核对回执，禁止自动重发不明写入 |

旧页面与员工接口保持原有身份和错误格式。服务不接受未声明的 v1 请求字段，破坏性修改需新版本路径。替换模型、框架或存储时保留命令和状态含义，以同一客户端验证等待、补料、求助及交付。单独执行 `make test FILE=tests/open-api.test.mjs` 检查网关，员工执行和 SDK 集成证据另见验收记录。
