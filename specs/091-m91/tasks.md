<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M91 原生 PostgreSQL、连接池与故障恢复 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/postgres-health.test.mjs](../../tests/postgres-health.test.mjs)
- [tests/postgres-recovery.test.mjs](../../tests/postgres-recovery.test.mjs)

## 逐项记录

### A149 连接限额与空闲探测 · 本机通过

- [x] 核对本机行为。[连接池受控驱动](../../tests/postgres-health.test.mjs)覆盖组上限、事务内跳过探测、探测与写入竞争、失锁、主动关停和故障释放。
- 验证边界。模拟驱动不代表原生数据库
- [查看原始验收记录](../../docs/acceptance/M91-M91.md)

### A150 原生争用与备份恢复 · 本机通过

- [x] 核对本机行为。[恢复演练](../../tests/postgres-recovery.test.mjs)已核对隔离门禁和 SQLite 两次重启的回执不重复。[隔离复验](../../docs/acceptance/local-verification.md)在原生 PostgreSQL 15.15 上核对双进程争锁、断流、索引、备份、恢复和重启后的单一未知回执。
- 验证边界。仅单实例与可控网络中继，未做生产主备切换
- [查看原始验收记录](../../docs/acceptance/M91-M91.md)
