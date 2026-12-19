# M80 网页如何接入统一员工运行时

员工工作台、秘书简报和模型验收仍提交原来的业务命令。[HTTP 传输层](../../frontend/infrastructure/transport/http.ts)根据当前页面的公开会话选择一次请求路径。[员工适配器](../../frontend/infrastructure/transport/employees.ts)保留公司、客户端、任务编号、版本和收件确认。调度器继续负责同人串行、异人并行、工具授权和费用核对。页面不另建员工会话，也不根据请求是否返回来判断任务已完成。

## 页面协商

本机服务的 [publicSession](../../backend/src/http/page.ts) 仅公布可用入口。[页面渲染器](../../shared/contracts/session.ts)只从数组中选择已知名称，写入本机凭据标签的 `data-agent-runtime` 属性。合并部署与[独立网页进程](../../frontend/host/bridge.mjs)复用同一渲染器。独立进程只向配置的回环 API 端口转发，首页公开会话上限为 256 KiB，业务请求与响应采用流式转发。

| 会话声明 | 值班命令 | 自主员工命令 |
| --- | --- | --- |
| 本机未声明、空数组或旧服务 | `/api/duty` | `/api/harness` |
| 仅 `duty` | 统一协议 | `/api/harness` |
| 仅 `harness` | `/api/duty` | 统一协议 |
| 两者都声明 | 统一协议 | 统一协议 |
| 独立同步站、离线文件 | 禁止发送 | 禁止发送 |

新协议沿用同源 POST、当前页面认证、取消信号和原超时，不带 Cookie，不跟随重定向。调用方只能选择业务入口，不能直接选择统一地址或用请求体替换身份。模型验收保留原页面和模型路由的授权核对。工具执行、模型生成、云同步、节点及支付回调保持各自的路径和权限。

## 一次命令与一次回执

1. 发送前固定入口和动作。值班使用 `command.action`，自主员工使用 `command.op`。统一路径 `/api/agent-runtime` 接收 `{version: 1, source, command}`。业务字段完全保留在 `command` 内。
2. 成功时只接受 `{version: 1, source, action, receipt}`。版本、入口和动作必须匹配，回执必须为对象。解包只读一次响应体，防止大账本重复序列化。回执内部的版本和业务归属仍由对应模块验证。
3. HTTP 错误沿用单层 `{error}`。统一协议读取错误体最多 64 KiB。值班仅对明确的 400 拒绝或 413 超限结束当前提交。断线、取消、超时、响应不匹配或入口撤下时，传输层都不会改走另一条路径或自动重发。恢复时先按原工作编号核对记录和账单。

## 资源与回退

值班内层请求上限 160,000 字节，自主员工内层上限 1 MiB。历史读取保留分页游标，禁止确认收件。[历史页](../../frontend/infrastructure/transport/dutyHistory.ts)响应预算为 64 KiB，[模型验收](../../frontend/infrastructure/transport/models.ts)为 17 MiB。两者仅对统一协议的成功响应额外预留 128 字节。超限和提前拒绝时取消未读流。

日常查询继续使用版本、增量和单票投影。首次同步或版本回退仍可能读取完整账本，内存开销随历史增长，依赖见[账本性能设计](ledger-performance.md)。本次不新增缓存、数据库、文件或持久化凭据。

按入口回退时设置 `CONSORS_RUNTIME_ENTRIES=duty` 或 `harness`，只保留指定入口使用新协议。设置 `legacy` 可让两者都使用旧路径。重启服务后刷新页面取得新凭据。已发出的工作继续按原编号核对，旧页面可访问保留的旧接口。

## 模块验证

分别执行 `npm run test:module -- tests/runtime-client.test.mjs` 和 `npm run test:module -- tests/transport-layers.test.mjs`。前者使用模拟页面与受控响应验证协商、回执、取消和读取预算，后者验证旧页面与传输权限。独立进程由 [split 测试](../../tests/split.test.mjs)单独验证。以上客户端用例不衡量真实模型决策效果和长期内存占用。
