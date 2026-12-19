<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M16 智能会议 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m16.test.mjs](../../tests/m16.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/local-sessions.test.mjs](../../tests/local-sessions.test.mjs)
- [tests/ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)

## 逐项记录

### A35 智能会议 · 本机通过

- [x] 核对本机行为。[m16.test.mjs](../../tests/m16.test.mjs) 点名自动发言后暂停，推进计时器无新增发言。插话、轮数、模型次数上限及同一决议只派一单均通过。 2026-12-19 [专项](../../tests/local-sessions.test.mjs)验证会议按发言人登记，模型发言不重复计数。
- 验证边界。真实上游中断后的费用
- [查看原始验收记录](../../docs/acceptance/M12-M23.md)
