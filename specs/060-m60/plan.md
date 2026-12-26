# M60 分布式调度 · 技术设计

## 职责与边界

组织将已授权的文本任务交给可信节点。站点持有队列和计时权，节点仅运行两种固定规则，不能执行原文中的脚本。排队和交付不依赖浏览器持续在线。

## 入口与依赖

[WorkersPanel.tsx](../../frontend/modules/platform/views/WorkersPanel.tsx) 接收 M58 文稿，经过 [enterprise.ts](../../backend/src/modules/organization/application/enterprise.ts) 核验 M59 组织角色。独立节点通过 [worker60.mjs](../../scripts/worker60.mjs) 访问 `/api/worker60`，站内临时节点复用同一领取流程。

## 数据与接口

[openDispatchQueue](../../backend/src/modules/organization/application/workers.ts) 管理 SQLite 的 `m60_nodes` 与 `m60_jobs`。成员走 `request`，机器走 `worker`。站点只存节点密钥和租约的摘要，按组织、发件人及请求编号去重，并比较内容摘要。

实现分层见[dispatch.ts](../../backend/src/modules/organization/domain/dispatch.ts)、[dispatch.ts](../../backend/src/modules/organization/application/dispatch.ts)、[queue-store.ts](../../backend/src/modules/organization/persistence/queue-store.ts)。

## 关键流程与设计取舍

写锁内先清理失权或超时任务，再按入队时间和行号领取。每节点同时持有一单，租约 15 秒，心跳续至最多 120 秒。站点用 `executeDispatch` 复算交稿，成功时在同一事务清空输入、写审计并调用 M61 计量。超时允许重算，旧租约不能交稿。

## 异常与验证

三次领取仍超时则结束。计量失败回滚交付。[m60.test.mjs](../../tests/m60.test.mjs) 用临时库、回环 HTTP 和两个独立进程检查争抢、重启接管、重复回执及撤权。跨设备网络故障另测。

## 跨层回归

- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

企业组织列表提供调度所需的组织编号，队列返回当前节点与任务的编号。两处说明可相互查阅，不自动选择节点或派发任务。验收只在隔离账号内注册、核对一次性下载并撤销临时节点。另向队列提交合成原文，核对取消、本站执行和下载，未连接外部执行器。
