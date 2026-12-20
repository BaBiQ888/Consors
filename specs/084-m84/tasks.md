<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M84 事件驱动与自主唤醒 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/wake-tools.test.mjs](../../tests/wake-tools.test.mjs)
- [tests/wake-clock.test.mjs](../../tests/wake-clock.test.mjs)
- [tests/wake-replay.test.mjs](../../tests/wake-replay.test.mjs)
- [tests/wake-automatic.test.mjs](../../tests/wake-automatic.test.mjs)
- [tests/wake-integrity.test.mjs](../../tests/wake-integrity.test.mjs)
- [tests/wake-status.test.mjs](../../tests/wake-status.test.mjs)
- [tests/wake-desk.test.mjs](../../tests/wake-desk.test.mjs)
- [tests/runtime-parity.test.mjs](../../tests/runtime-parity.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)

## 逐项记录

### A128 订阅与自主判断 · 本机通过

- [x] 核对本机行为。[工具与模型输入](../../tests/wake-tools.test.mjs)、[不同观察下的决策](../../tests/wake-replay.test.mjs)与[自动回信、审批](../../tests/wake-automatic.test.mjs)验证自主等待、分支权限、回信收齐和实际结果触发。
- 验证边界。真实模型自主选择时机和答案质量另验
- [查看原始验收记录](../../docs/acceptance/M84-M84.md)

### A129 控制与可见性 · 本机通过

- [x] 核对本机行为。[工作台](../../tests/wake-desk.test.mjs)、[状态和入口](../../tests/wake-status.test.mjs)、[计时](../../tests/wake-clock.test.mjs)与[多单协作](../../tests/m70.test.mjs)验证静默、恢复、停单、同人限速和跨员工执行。
- 验证边界。真机多窗口、休眠和辅助技术另验
- [查看原始验收记录](../../docs/acceptance/M84-M84.md)

### A130 重放与恢复 · 部分验证

- [x] 核对本机行为。[完整性与风暴](../../tests/wake-integrity.test.mjs)、[协议切换](../../tests/runtime-parity.test.mjs)、[重启重放](../../tests/wake-replay.test.mjs)及[员工数据库](../../tests/employee-postgres.test.mjs)验证重复、过期、未知回执、撤权和回滚。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)收件唤醒后中断决策，恢复后同事件重放去重，同号异文被拒。
- [ ] 继续复验。事件积压下的长期堆占用和实账待核对
- [查看原始验收记录](../../docs/acceptance/M84-M84.md)
