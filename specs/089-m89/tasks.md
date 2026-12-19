<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M89 员工自主协商、异议处理与动态组织协作 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/invitation-discovery.test.mjs](../../tests/invitation-discovery.test.mjs)
- [tests/invitation-deadlines.test.mjs](../../tests/invitation-deadlines.test.mjs)
- [tests/dissent-runtime.test.mjs](../../tests/dissent-runtime.test.mjs)
- [tests/dissent-protocol.test.mjs](../../tests/dissent-protocol.test.mjs)
- [tests/dissent-planner.test.mjs](../../tests/dissent-planner.test.mjs)
- [tests/dissent-desk.test.mjs](../../tests/dissent-desk.test.mjs)
- [tests/entry-client.test.mjs](../../tests/entry-client.test.mjs)
- [tests/entry-index.test.mjs](../../tests/entry-index.test.mjs)

## 逐项记录

### A143 按需组织与退出 · 本机通过

- [x] 核对本机行为。[受控模型](../../tests/dissent-runtime.test.mjs)按材料独立完成或按能力邀请，循环委派退出。[响应时限](../../tests/invitation-deadlines.test.mjs)与[邀请](../../tests/invitation-runtime.test.mjs)覆盖拒绝、超时与撤权。
- 验证边界。真实模型选人和处置质量需另验
- [查看原始验收记录](../../docs/acceptance/M89-M89.md)

### A144 异议依据与分项取舍 · 本机通过

- [x] 核对本机行为。[异议协议](../../tests/dissent-protocol.test.mjs)验证证据、版本、嵌套和上限。[决策输入](../../tests/dissent-planner.test.mjs)与[运行时](../../tests/dissent-runtime.test.mjs)核对取舍和实际改派。
- 验证边界。依据的真实性需用户结合原文判断
- [查看原始验收记录](../../docs/acceptance/M89-M89.md)

### A145 跨入口状态与恢复 · 本机通过

- [x] 核对本机行为。[后台](../../tests/dissent-desk.test.mjs)、[来源](../../tests/entry-client.test.mjs)和[重启重放](../../tests/dissent-runtime.test.mjs)核对历史、当前计数、会话与用量。
- 验证边界。JSDOM 与临时 SQLite，未验证多机切换或实际扣费
- [查看原始验收记录](../../docs/acceptance/M89-M89.md)
