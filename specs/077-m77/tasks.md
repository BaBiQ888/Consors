<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M77 求助补料与续办 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/continuation.test.mjs](../../tests/continuation.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)
- [tests/continuation-desk.test.mjs](../../tests/continuation-desk.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)

## 逐项记录

### A104 从求助补料 · 本机通过

- [x] 核对本机行为。[续办界面](../../tests/continuation-desk.test.mjs)与[准入](../../tests/continuation.test.mjs)验证原文默认留空、主动复制、修改后重新授权、草稿替换确认与跨范围拒绝。
- [查看原始验收记录](../../docs/acceptance/M77-M77.md)

### A105 新证据与自主行动 · 部分验证

- [x] 核对本机行为。[受控模型](../../tests/continuation.test.mjs)按当单证据两次求助再交稿，三单共用同一员工会话，六次决策按单计量，重放未增加调用。
- [ ] 继续复验。真实供应商的决策、隐私行为与账单尚需复验
- [查看原始验收记录](../../docs/acceptance/M77-M77.md)

### A106 续办追踪与防重复 · 本机通过

- [x] 核对本机行为。[事务与重启](../../tests/continuation.test.mjs)、[摘要](../../tests/work-status-harness.test.mjs)和[状态界面](../../tests/work-status-desk.test.mjs)验证竞争只接一单、短回执、历史分组、清除后防重放和写入回滚。
- [查看原始验收记录](../../docs/acceptance/M77-M77.md)
