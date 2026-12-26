# M41 多人协作 · 技术设计

## 职责与边界

同站不同账号围绕明确共享的一张工作单协作。发起人负责邀请、分配和验收，协作者可以讨论，只有当前负责人能交稿。只读成员只能查看。入组不授予访问私人任务或整份公司存档的权限。

## 入口与依赖

[CollaborationPanel.tsx](../../frontend/modules/collaboration/views/CollaborationPanel.tsx) 管理邀请列表、新单和稿件。M22 提供登录会话。M40 可接收工作单引用及材料做私人摘录，回填后仍需核对并明确交稿。M42 展示可访问的邀请和工作进展。

## 数据与接口

[collaboration.ts](../../frontend/modules/collaboration/application/collaboration.ts) 定义 `Summary`、`Inbox` 和 `Order`。`collab` 在请求前后核对登录，`refOf` 仅提取单号与版本。服务端 [collaboration.ts](../../backend/src/modules/organization/application/collaboration.ts) 的 `openCollaborationService` 按工作单分表保存成员、邀请、事件和历次交付。

## 关键流程与设计取舍

成员接受有效邀请后才能读取材料。修改在事务中核对成员、角色、阶段和版本，讨论也会推进版本。退回后可从旧稿修订，稿次与工作单版本分开。撤权删除成员关系，若移除未结单的负责人则重新等待分配。

## 异常与验证

拒绝越权及过期写入，通知按现有成员关系和加入版本重算。[m41.test.mjs](../../tests/m41.test.mjs) 以多账号验证邀请过期、版本冲突、返工验收、云端转交和撤权。

## 跨层回归

- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

### 撤销邀请与线上复验

[公司助手](../../frontend/modules/employees/application/business/orgCollaboration.ts)在展示确认页前，从原工作单的有效邀请中检查编号与有效期，列出对应受邀人和角色。无法匹配时只能重新查询，确认后服务端仍要核对版本、权限及有效性。两名用户各在独立页面通过授权栏注册，邀请取消、拒绝或退出后由发起人重新发出有效邀请。新邀请和交付均由本次会话生成。验收检查见[线上进度](../../docs/acceptance/M110-online.md)。回退时不需变更存量邀请。

指派负责人前检查当前工作单的成员账号与编辑角色。已加入或仍有有效邀请的同一账号不再进入重复邀请确认。账号沿用服务端的 NFKC、首尾空白及小写规则。云端摘录任务和原协作单各有编号，工具目录在查看其一后保留双方的公开说明。提交云端稿仍由原执行器核对来源、版本、交付状态和负责人。
