# M59 企业组织 · 技术设计

## 职责与边界

以同步站账号为主体管理组织、部门、五种角色与审计。组织独立于本机游戏公司。部门用于分组，实际权限取决于账号在当前组织的角色。

## 入口与依赖

[TenantsPanel.tsx](../../frontend/modules/organization/views/TenantsPanel.tsx) 使用 M22 登录身份。[enterprise.ts](../../backend/src/modules/organization/application/enterprise.ts) 将组织权限检查接入 M60 调度和 M61 计费。离线页面只展示权限矩阵。

## 数据与接口

[tenants.ts](../../frontend/modules/organization/application/tenants.ts) 定义 TenantInbox、TenantMember 和 TenantDetail。服务端 [openTenants](../../backend/src/modules/organization/application/tenants.ts) 提供 request、require 与 audit，按组织编号查询 SQLite。tenantReport 仅在本次审计导出中为账号分配别名。

实现分层见[membership.ts](../../backend/src/modules/organization/domain/membership.ts)、[membership.ts](../../backend/src/modules/organization/application/membership.ts)、[membership-store.ts](../../backend/src/modules/organization/persistence/membership-store.ts)。

## 关键流程与设计取舍

定向邀请有效二十四小时。接受时再次校验目标账号、邀请人权限和部门归属。修改成员须匹配组织版本。变更期间同步清理失权者的邀请，并调用 M60 的 sweep 撤销相应节点和未完成任务，随后提交审计与版本。

## 异常与验证

清理失败会回滚成员变更。重授权限不能复活旧任务及密钥。[m59.test.mjs](../../tests/m59.test.mjs) 验证跨账号、跨组织隔离和审计导出，[market.test.mjs](../../tests/market.test.mjs) 验证撤权后立即恢复的调度行为。

## 跨层回归

- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

## 0.74.0 执行与资源约束

组织库按快照归属和排序条件增设索引。保留独立的用户身份、租约和回收语义，不能以员工会话代替组织授权。

[实现](../../backend/src/modules/organization/persistence/station.ts) · [设计与恢复](../../docs/architecture/storage-performance.md) · [storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

### 企业组织对话与隔离验证

[企业工具](../../frontend/modules/employees/application/business/orgEnterprise.ts)让模型通过当前账号的组织列表、详情和邀请查询所需编号与版本。组织列表支持可选的名称子串筛选，省略时保留所有可见组织和收到的邀请，同名结果不自动选定。修改时仍由模型传入实际编号，执行器核对权限与版本。撤销前按当前组织待处理列表核对有效期、账号和角色，用户可在确认页识别受邀人。服务端仍检查组织版本与操作者权限。隔离验收分别以组织所有人和受邀人对话，新的邀请由当前会话重新办理。撤回工具声明和确认前检查不改变原有组织记录。

### 角色列表与前后端类型

组织角色原在前端标签、后端权限表类型和两种数据库的 CHECK 约束中各列一份。现由[组织契约](../../shared/contracts/organization.ts)给出 `OrganizationRole`，前端标签表和后端 `Role` 都按它定型，增删角色时漏改任一边会直接类型报错。CHECK 约束写在已建表里，改动需要迁移，仍手工保持一致。契约只含类型，后端编译后不新增运行时依赖。复验：`m59`、`business-organization`、`organization-layers`、`split`、`release-inputs` 各自单独运行，`npm run check:package` 通过。
