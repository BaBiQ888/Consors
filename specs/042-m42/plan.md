# M42 消息中心 · 技术设计

## 职责与边界

合并当前公司和当前账号可见的进展、异常和待办。消息提供定位入口，标为已读只更新阅读状态，审批、重试和费用核对由原模块执行。

## 入口与依赖

[InboxBell.tsx](../../frontend/modules/collaboration/views/InboxBell.tsx) 供办公室和经营工作台共享订阅与未读数。[InboxPanel.tsx](../../frontend/modules/collaboration/views/InboxPanel.tsx) 展示筛选、批量标记和详情入口。账号消息通过 M22 会话拉取，定位到 M40 任务、M41 工作单或邀请。公司侧取自任务、项目、M13 团队和后台回执。

## 数据与接口

[inbox.ts](../../frontend/modules/collaboration/application/inbox.ts) 的 `companyNotices` 生成本地 `Notice`，`accountNotices` 校验 `RemoteNotice` 并分配账号范围。`entries` 按标识去重、排序并附上已读标志生成 `Entry`，`select` 按来源和状态取交集。

## 关键流程与设计取舍

同一交付优先显示工作记录，未核费用仍单列。`mark` 分范围保存不含正文的标识，超额时退回内存。批量已读作用于当前筛选全集。`refresh` 只接纳当前会话的最新响应，退出立即撤销请求并清空账号内容。

## 异常与验证

断线隐藏旧结果，拒绝通知不影响站内阅读。[m42.test.mjs](../../tests/m42.test.mjs) 验证双入口同步、跨公司隔离、迟到回包、账号过期、定位和撤权。
