<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M80 统一 Agent Runtime · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/runtime-gateway.test.mjs](../../tests/runtime-gateway.test.mjs)
- [tests/runtime-client.test.mjs](../../tests/runtime-client.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/runtime-kernel.test.mjs](../../tests/runtime-kernel.test.mjs)
- [tests/runtime-duty.test.mjs](../../tests/runtime-duty.test.mjs)
- [tests/runtime-harness.test.mjs](../../tests/runtime-harness.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/runtime-parity.test.mjs](../../tests/runtime-parity.test.mjs)
- [tests/m72.test.mjs](../../tests/m72.test.mjs)
- [tests/ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)
- [tests/backend-types.test.mjs](../../tests/backend-types.test.mjs)

## 逐项记录

### A116 命令与状态兼容 · 本机通过

- [x] 核对本机行为。[网关](../../tests/runtime-gateway.test.mjs)、[网页](../../tests/runtime-client.test.mjs)和[分端](../../tests/split.test.mjs)验证版本、独立开关、响应校验、令牌轮换、旧入口、禁用和限额。[工作台](../../tests/harness.test.mjs)验证状态、续办、返工与记忆。 [巡视、交稿对比与面对面交流](../../docs/acceptance/office-patrol.md)。
- 验证边界。不涵盖未来公共 SDK
- [查看原始验收记录](../../docs/acceptance/M80-M80.md)

### A117 员工执行和授权 · 本机通过

- [x] 核对本机行为。[内核](../../tests/runtime-kernel.test.mjs)、[值班](../../tests/runtime-duty.test.mjs)、[自主单](../../tests/runtime-harness.test.mjs)及[并行调度](../../tests/duty-concurrency.test.mjs)核对跨入口串行、解除等待、临时降额、撤权与迟到结果。
- 验证边界。受控决策和工具，未评估真实模型质量
- [查看原始验收记录](../../docs/acceptance/M80-M80.md)

### A118 重放与恢复 · 部分验证

- [x] 核对本机行为。[回环对照](../../tests/runtime-parity.test.mjs)验证同一工作在两种协议和重启后的事件、费用与会话。[进程恢复](../../tests/m72.test.mjs)与[数据库](../../tests/postgres.test.mjs)另验未决调用和存储。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)合成在途记录经 SQLite 和 PostgreSQL 重启、切换后保留原会话和单次未知用量。
- [ ] 继续复验。真实外部工具故障和供应商账单待核对
- [查看原始验收记录](../../docs/acceptance/M80-M80.md)
