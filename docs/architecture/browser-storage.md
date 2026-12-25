# 浏览器数据归属与分阶段迁移

切换数据库驱动只影响后台仓储。现有页面仍按来源访问 `localStorage`。[本机工作台](../guides/start.md)、[独立同步站](../guides/team-deploy.md)与离线文件处于不同的存储范围。切换端口或域名后，旧工作区仍需在原入口核对。服务端新增的迁移步骤不能隐式上传本地数据。

[M112 桌面工作区](../../specs/112-m112/plan.md)在 WebView 保留同步写入，同时将公司存档、当前公司和原确认编号写入应用数据目录。每个业务请求先等本机副本回读，安装身份必须与原目录配对。浏览器、同步站和离线页保持原有存储范围。

## 数据清单

下表的键均带前缀 `consors:`。公司、员工和版本等动态后缀已省略。导出一家公司只带便携存档允许的内容。

| 键 | 当前写入方与用途 | 后续归属 |
| --- | --- | --- |
| `workspaces:v1` | [工作区](../../frontend/modules/platform/application/storage.ts)保存公司列表、项目与内容、当前公司、离线员工会话及部分值班交接记录。使用单页写入租约和原存档比对 | 优先将联网公司、项目正文与版本交由后端管理。离线版保留独立存档。业务回执单独核对 |
| `version:v1` | [存档面板](../../frontend/modules/platform/views/StoragePanel.tsx)最多保存 12 份用户主动创建的便携版本 | 保留本地备份。用户选择上传的版本遵守站点配额 |
| `local-files:v1` | [离线工作区](../../frontend/modules/platform/application/persistentWorkspace.ts)按公司存储文件和版本。服务版经独立工作区接口读写 | 由用户选择目录，再按版本迁移。后端管理文件元数据与引用，正文按授权取用 |
| `m54:v1` | [本地知识记忆](../../frontend/modules/knowledge/application/memoryStore.ts)按公司和员工保存材料、期限、索引或向量 | 逐条确认用途与可见范围，按原文及权限重建索引。禁止自动变成 M79 跨单记忆 |
| `plugins:v1`、`m56:templates:v1` | [插件目录](../../frontend/modules/tools/application/plugins.ts)与[工作流模板](../../frontend/modules/projects/views/WorkflowPanel.tsx)按公司管理 | 只同步经核对的配置与版本。重新核对工具来源和权限，禁止继承执行授权 |
| `duty:v1`、`harness:v1` | [安装身份](../../frontend/infrastructure/transport/client.ts)与[自主单使用标记](../../frontend/modules/employees/hooks/harnessClient.ts) | 保留设备范围。不得用客户端标记还原权限，或把两台设备的员工身份直接拼接 |
| `entry:pending:v1` | [自主派工](../../frontend/modules/employees/hooks/entryConsent.ts)在 `sessionStorage` 暂存本标签页至多 32 个待核对来源与工作编号，无正文和权限 | 仅供回执核对，不导出。关页后从工作台确认原单 |
| `sync:v1` | [同步映射](../../frontend/modules/platform/application/cloud.ts)记录本地公司对应的站点快照编号、基准版本和别名 | 留在设备。以当前账号的服务端快照列表重新核验归属 |
| `inbox:v1`、`lighting:v1`、`trace:v1` | [已读标记](../../frontend/modules/collaboration/application/inbox.ts)、[灯光](../../frontend/modules/office/application/studio.ts)及[诊断摘要](../../frontend/modules/quality/application/trace.ts) | 留在设备。诊断记录限制为 500 项，禁止作为后台计费、重试或任务完成依据 |

[登录会话](../../frontend/modules/platform/application/cloud.ts)和页面令牌只在当前页面使用。服务端 [M79 长期记忆](memory-store.md)由员工会话仓储持久化。浏览器没有权限通过导入一份备份替换这些数据。

## 联网工作区的迁移顺序

下列步骤为后续迁移约束。M79.5 只整理归属，不更改浏览器键、回执握手或默认上传行为。

1. **确认身份。** 按客户端、账号、公司与员工核对现有映射。用户选择要上传的公司及版本。没有映射时创建待确认副本，禁止按同名员工或相同名称自动合并。
2. **对账后锁定写入方。** 先下载本地备份。核对待处理任务、外部执行和费用。目前[值班客户端](../../frontend/modules/platform/application/duty.ts)只有在本地存档可再次读到确认编号时才发送确认。新的服务端持久化回执通过断线与重启测试之前，保留原握手。结果未知时按旧编号查询，不能重新派工。
3. **分批导入。** 先同步公司与项目元数据，随后按内容版本、文件和来源分别处理。每批绑定授权范围、基准版本及幂等编号。对版本冲突显示差异并保留双方副本。列表分页返回编号、版本、状态和摘要，正文仅在明确打开时读取。
4. **切换与回退。** 对照记录数、版本号、来源和抽样正文。服务端提交并成功回读后，联网页面才将写入权切给后端。丢失回执时按幂等编号查询。核对失败保留本地原件并暂停覆盖。回退前先留存切换后的变更，跨端冲突由用户核对。

迁移验收应分别覆盖旧存档损坏、浏览器拒绝写入、刷新或更换设备、并发编辑、上传中断、权限撤回和遗忘后的恢复。记录每批响应字节、峰值内存与完成后回落情况。清除浏览器数据会丢失尚未同步的内容和安装身份，无法用重新登录替代本地备份。
