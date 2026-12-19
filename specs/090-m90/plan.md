# M90 长期记忆分层、压缩、检索与遗忘

[需求](spec.md) · [用户操作与回退](../../docs/M90.md) · [验收](../../docs/acceptance/M90-M90.md)

## 职责与边界

当单事实从当前任务读取，个人经验使用 M75 的独立授权。M79 本人目录新增偏好、组织知识副本，与个人摘要分层。仍由用户确认每条可复用摘要、每次更正及每张单的参与人授权。跨员工共享、全库语义检索留给 M98。记忆不得转化为执行权限。

## 入口与依赖

- [管理入口](../../frontend/modules/employees/views/MemoryDesk.tsx)、[分类选择](../../frontend/modules/employees/views/MemoryLayers.tsx)、[管理回执](../../frontend/modules/employees/hooks/useMemoryDesk.ts)、[派工清单](../../frontend/modules/employees/views/MemoryChoice.tsx)与[目录读取](../../frontend/modules/employees/hooks/useMemoryIndex.ts)共用[校验契约](../../shared/contracts/memory.ts)。详见[前端说明](../../docs/architecture/memory-layers-ui.md)。
- [管理服务](../../backend/src/modules/employees/application/memory-commands.ts)核对来源与版本，[派工](../../backend/src/modules/employees/domain/orders.ts)拒绝自报分类。[模型输入](../../backend/src/modules/employees/application/plan-turn.ts)通过[观察端口](../../backend/src/modules/employees/application/ports.ts)与[检索工具](../../backend/src/modules/employees/application/memory-tools.ts)在本轮按需读取，见[检索说明](../../docs/architecture/memory-recall.md)。
- [仓储类型](../../backend/src/modules/employees/application/employee-store.ts)与[记忆仓储](../../backend/src/modules/employees/adapters/memory.ts)由[SQLite](../../backend/src/modules/employees/adapters/sqlite.ts)、[版本门禁](../../backend/src/infrastructure/storage/sqlite-version.ts)和[PostgreSQL](../../backend/src/modules/employees/adapters/postgres.ts)装配。离线[迁移](../../scripts/storage-import.mjs)区分旧库与缺列的新版备份。

## 数据与接口

员工库 v3 增加带约束的 layer 列，旧值为 personal。保留原主键、目录外键、按员工和标题的唯一索引，不按类别另建索引。按空间和员工最多读取 8 条，跨员工派工清单仅发标题、可选类别与版本。完整摘要只供本人管理或授权任务局部检索。无新文件、向量库、后台作业或长驻缓存。详见[迁移和检索边界](../../docs/architecture/memory-layers.md)。

## 关键流程与设计取舍

压缩由用户确认，保留标识、标题、类别和原来源，内容必须严格缩短。更正可改绑本人同会话的有效交付。先校验变更再停止依赖旧版本的整单，写入时在事务内再核对版本。崩溃可能留下已停止的工作与旧目录，恢复时不得自动重新派单。遗忘最后一条仍保留轮换后的版本。

模型可按旧序号或按分类、关键词选择未读项。先查标题再查正文，返回单一匹配，仍需通过原工具授权。目录和摘要按轮验证，不保存搜索词，每任务最多成功读取两条。新材料可以推翻原有摘要。受邀者在接单前看不到记忆。

## 异常与验证

- A146 [分层和更正](../../tests/memory-layers.test.mjs)、[交互](../../tests/memory-layers-ui.test.mjs)、[共用夹具](../../tests/memory-ui-fixture.mjs)、[原派工](../../tests/memory-choice.test.mjs)及[旧管理](../../tests/memory-desk.test.mjs)检查来源与异常回执。
- A147 [检索选择](../../tests/memory-recall.test.mjs)、[原工具](../../tests/memory-tools.test.mjs)、[命令](../../tests/memory-commands.test.mjs)和[协商联调](../../tests/dissent-runtime.test.mjs)验证权限与隔离。不能撤回先前已发出的内容。
- A148 [旧库](../../tests/memory-store.test.mjs)、[迁移恢复](../../tests/storage-migration.test.mjs)、[版本门禁](../../tests/storage.test.mjs)验证 SQLite。原生[员工库](../../tests/employee-postgres.test.mjs)与[导入](../../tests/transfer-storage.mjs)由[临时库入口](../../tests/postgres.test.mjs)复验。降级须恢复旧程序与配套备份。
