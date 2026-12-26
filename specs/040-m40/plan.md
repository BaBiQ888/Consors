# M40 云端任务 · 技术设计

## 职责与边界

独立同步站接单后按约定时间运行本地 Pi 摘录。提交页面退出后，在线主机仍可工作。任务属于登录账号，正文不随公司快照共享，也不会自动交到协作工作单。

## 入口与依赖

[CloudTasksPanel.tsx](../../frontend/modules/platform/views/CloudTasksPanel.tsx) 使用 M22 会话和 `cloudPost` 管理队列。[station.ts](../../backend/src/modules/organization/application/station.ts) 传入已认证账号，调度队列并将终态通知提供给 M42。来自 M41 的请求另经 `assertWorkspaceRef` 核对当前分配和版本。

## 数据与接口

[cloudTasks.ts](../../frontend/modules/platform/application/cloudTasks.ts) 定义 `Draft`、`WorkspaceRef` 和 `Job`。服务端 [jobs.ts](../../backend/src/modules/organization/application/jobs.ts) 的 `openCloudJobs` 提供 `request`、`tick`、`notifications` 和 `close`。SQLite 表 `m40_jobs` 用账号与任务号组成主键，保存到期时间、租约及状态。

## 关键流程与设计取舍

提交时核对授权和配额。同号同内容可在断线后取回接单结果。队列原子领取到期或租约过期的任务，完成写回须匹配运行状态和租约。停止清除输入并使旧执行失去写回资格，删除后保留有限期的防重记录。

## 异常与验证

[m40.test.mjs](../../tests/m40.test.mjs) 验证重启恢复、并发领取、停止与账号隔离。独立 HTTP 站验证另一会话可停止本账号任务、其他账号无法停止，实体双机联网尚需验证。

## 跨层回归

- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

任务队列自检复用 M31 首次读取的页面凭证，连接码与队列状态在一次时限内核对。切换实例后旧凭证失效，应从头重查。[中途重启用例](../../tests/m40.test.mjs)也核对每次仅取一次首页。

公司助手的云端任务目录注明摘录目标、原文和文件的互斥关系，以及延迟秒数。完整验收分别核对定时任务和立即执行的任务。前者核对延迟、排队、停止及删除回执，后者核对实际交稿、办公副本与下载原文是否一致。[线上记录](../../docs/acceptance/M110-online.md)只保留脱敏结果，撤回说明和验收规则不改变队列状态。
