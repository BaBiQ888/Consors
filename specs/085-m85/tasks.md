<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M85 存储与运行性能治理 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/work-payloads.test.mjs](../../tests/work-payloads.test.mjs)
- [tests/entry-index.test.mjs](../../tests/entry-index.test.mjs)
- [tests/file-storage.test.mjs](../../tests/file-storage.test.mjs)
- [tests/storage-migration.test.mjs](../../tests/storage-migration.test.mjs)
- [tests/storage-recovery.test.mjs](../../tests/storage-recovery.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)
- [tests/entry-query.test.mjs](../../tests/entry-query.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)
- [tests/postgres-office-load.test.mjs](../../tests/postgres-office-load.test.mjs)

## 逐项记录

### A131 快照与正文 · 本机通过

- [x] 核对本机行为。[正文存储](../../tests/work-payloads.test.mjs)、[工作区文件](../../tests/file-storage.test.mjs)和[自主工作恢复](../../tests/storage-recovery.test.mjs)验证压缩、版本、回收、同一员工会话、重启补证与撤权。
- 验证边界。合成文本和受控模型，不代表任意文件分布与实际判断质量
- [查看原始验收记录](../../docs/acceptance/M85-M85.md)

### A132 来源查询与负载 · 本机通过

- [x] 核对本机行为。[来源索引](../../tests/entry-index.test.mjs)、[状态分页](../../tests/work-status-harness.test.mjs)和[同数据量对照](../../scripts/check-work-storage.mjs)验证有界查询、执行计划、条件读取、延迟、内存与磁盘。
- 验证边界。同机短时测量，未覆盖长期并发与真实网络
- [查看原始验收记录](../../docs/acceptance/M85-M85.md)

### A133 升级与故障恢复 · 部分验证

- [x] 核对本机行为。[旧库迁移](../../tests/storage-migration.test.mjs)、[员工升级](../../tests/employee-postgres.test.mjs)、[跨域导入](../../tests/transfer-storage.mjs)及[数据库执行入口](../../tests/postgres.test.mjs)验证异常中断、回滚、损坏拒绝和备份恢复。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)原生 PostgreSQL 15.13 主备追平后停主、提升备库，两次新进程接管验证。[部署复验](../../docs/acceptance/deployment-follow-up.md)同网段运行 PostgreSQL 16.11，办公线程连续读写五分钟，验证锁超时、恢复及连接释放。
- [ ] 继续复验。生产负载下的连接池表现与长期内存走势待测
- [查看原始验收记录](../../docs/acceptance/M85-M85.md)
