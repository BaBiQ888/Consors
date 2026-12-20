<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M90 长期记忆分层、压缩、检索与遗忘 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/memory-layers.test.mjs](../../tests/memory-layers.test.mjs)
- [tests/memory-layers-ui.test.mjs](../../tests/memory-layers-ui.test.mjs)
- [tests/memory-choice.test.mjs](../../tests/memory-choice.test.mjs)
- [tests/memory-desk.test.mjs](../../tests/memory-desk.test.mjs)
- [tests/memory-recall.test.mjs](../../tests/memory-recall.test.mjs)
- [tests/memory-tools.test.mjs](../../tests/memory-tools.test.mjs)
- [tests/memory-commands.test.mjs](../../tests/memory-commands.test.mjs)
- [tests/dissent-runtime.test.mjs](../../tests/dissent-runtime.test.mjs)
- [tests/memory-store.test.mjs](../../tests/memory-store.test.mjs)
- [tests/storage-migration.test.mjs](../../tests/storage-migration.test.mjs)
- [tests/storage.test.mjs](../../tests/storage.test.mjs)
- [tests/employee-postgres.test.mjs](../../tests/employee-postgres.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)

## 逐项记录

### A146 分层与来源管理 · 本机通过

- [x] 核对本机行为。[管理与派工](../../tests/memory-layers-ui.test.mjs)及[记忆分层](../../tests/memory-layers.test.mjs)验证类别、压缩、来源更正、旧草稿失效和跨人隔离。
- 验证边界。本人确认的组织知识副本，未验证多设备和真实浏览器
- [查看原始验收记录](../../docs/acceptance/M90-M90.md)

### A147 授权检索与遗忘 · 本机通过

- [x] 核对本机行为。[检索](../../tests/memory-recall.test.mjs)、[原工具](../../tests/memory-tools.test.mjs)及[邀请联调](../../tests/dissent-runtime.test.mjs)验证分类、关键词、旧版本撤销、遗忘与接单前隔离。
- 验证边界。仅受控模型，不含真实供应商对证据的判断
- [查看原始验收记录](../../docs/acceptance/M90-M90.md)

### A148 记忆存储升级与迁移 · 本机通过

- [x] 核对本机行为。[旧库升级](../../tests/memory-layers.test.mjs)和[恢复](../../tests/storage-migration.test.mjs)覆盖 SQLite 版本升级、失败回滚和目录保留。[隔离复验](../../docs/acceptance/local-verification.md)运行原生 PostgreSQL 员工升级与跨库导入，核对分层、隔离及失败回滚。
- 验证边界。使用 PostgreSQL 15.15 测试库，未测生产数据量
- [查看原始验收记录](../../docs/acceptance/M90-M90.md)
