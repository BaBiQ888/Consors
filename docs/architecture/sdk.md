# M86 Node SDK 的边界与恢复

本文保留 v1 契约。多应用分权、独立轮换和审计请参阅 [SDK 2.0 与迁移](../M100.md)。

[SDK 源码](../../sdk/consors.mjs) · [独立示例](../../examples/open-work.mjs) · [契约测试](../../tests/sdk.test.mjs) · [本机集成](../../tests/sdk-integration.test.mjs)

## 调用与信任关系

Node.js 22.13 及以上的受信任本机应用可以直接导入单个 ESM 文件。SDK 只依赖 Node 内置接口。应用创建 `createConsors({ origin, token, fetch, timeoutMs, logger })`，其中后三项可选。只接受 `http://127.0.0.1:端口`，端口 1024–65535，不带路径或末尾斜线。令牌为 64 位小写十六进制，应用应从安全配置读取。连接前独立确认本机进程与端口可信。回环 HTTP 没有对端身份认证，错误端口上的其他进程可能读取令牌。

所有调用以 `POST /api/v1/work` 发送 `Authorization: Bearer …` 和 JSON `{version:1, op, ...参数}`，禁止重定向、不带 Cookie 和页面凭据。SDK 不访问本地文件、员工数据库或网页会话。管理员在服务端绑定应用与工作范围。客户端不能选择公司、员工、模型或插件。令牌只交给受信任的传输适配器。日志观察器只收到操作名、HTTP 状态和固定结果码，观察器抛错不会改变回执。

调用方先用 `capabilities()` 核对应用、员工和所需操作。每次写入都要向用户展示实际范围并取得明确同意，SDK 不生成授权。服务端逐次校验身份、授权、工单和版本。员工依照实际观察、工具权限和剩余额度选择下一步。SDK 不代员工决策，也不建立会话、重复发起模型调用或自行判断工作完成。

| 方法 | 参数对象 | 解包后的回执 |
| --- | --- | --- |
| `capabilities` | 无 | `app, owner, operations` |
| `submit` | `id, goal, source, limit, approved:true` | `id, accepted:true` |
| `status` | `id, ifRevision?` | 当前状态，或 `id, revision, unchanged:true` |
| `evidence` | `id, wakeVersion, revision, eventId, text, approved:true` | 命令已受理 |
| `cancel` | `id, approved:true` | 命令已受理 |
| `accept` | `id, deliveryVersion, approved:true` | 命令已受理 |

`accepted:true` 在写回执里只表明对应命令已受理。成果、等待原因和验收状态重新读取 `status`。状态的 `revision` 是条件查询摘要。补料使用当前 `wake.version` 及整数 `wake.revision`，验收使用展示给用户的成果对应的 `deliveryVersion`。三者不可替换。

## 有界订阅和断线恢复

`subscribe({ id, ifRevision? }, { signal, intervalMs, maxPolls })` 是拉取式异步迭代器。首次立即读状态，之后每次请求携带上次观察的摘要，只在状态变化时返回快照。默认每轮间隔 1000 毫秒，允许 100–60000 毫秒。每次订阅默认最多发出 60 次请求，允许 1–3600 次，未变更也计入。迭代耗尽只说明观察预算用完。

- 使用 `for await` 串行消费，处理并保存快照成功后再持久化检查点。按服务、应用、员工和工单隔离检查点。调用方限制并行订阅数。每个迭代器至多一路在途，无后台预取。暂停在 `yield` 或执行 `break` 不保留轮询定时器。
- 断线时迭代器抛出错误。重新连接并核对能力后，用最后成功处理的 `revision` 作为 `ifRevision` 开启新订阅。丢失检查点时省略该参数。相邻请求之间的多个瞬态可能合并，不能用于逐事件审计。
- 所有方法接受第二参数 `{signal}`。中止请求或间隔等待只停止本地观察。要撤销工作需独立确认并发送 `cancel`，随后核对当前状态和已发生的费用。
- 每次请求默认超时 10000 毫秒，允许 1–120000 毫秒，覆盖响应读取。限制请求 64 KiB、响应解码前字节流 256 KiB。即便缺少长度头也会累计字节并在超限时取消读取。结束后释放读取锁、定时器和取消监听器。

## 错误与替换

`ConsorsError` 带 `code` 和 `status`。未取得可用 HTTP 状态时为 0。SDK 不转发异常原文、服务器错误正文、令牌、资料、工作编号或模型输出到日志。正常回执中的资料仍需由应用保护。

| 错误 | 调用方处理 |
| --- | --- |
| `INVALID_REQUEST`、`TOO_LARGE` | 核对必填字段、审批、版本和 UTF-8 大小 |
| `FORBIDDEN`、`NOT_FOUND` | 停止请求，核对管理员授予的应用、能力及工作范围 |
| `CONFLICT` | 重读原单，核对原编号、事件或交付版本，再决定是否重新授权 |
| `NETWORK`、`TIMEOUT`、`ABORTED`、`INVALID_RESPONSE`、`UNAVAILABLE` | 写入可能已生效，先核对原工作和回执，禁止盲目重发 |

替换 `fetch` 时保持标准 Fetch 签名、响应字节流、取消与禁止重定向的语义，禁用自动写重试。SDK 可以在传输超时后丢弃迟到响应，底层连接和定时器仍须由适配器响应 `signal` 及时释放。服务端模型和框架替换不影响该契约。v1 校验版本、编号及关键字段，允许追加状态字段；遇到其他版本拒绝解包，无旧入口降级。回退时停止订阅、核对在途写入并撤销应用令牌，原工作在平台继续管理。
