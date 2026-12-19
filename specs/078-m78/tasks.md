<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M78 自主工作单验收与返工 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/delivery-review.test.mjs](../../tests/delivery-review.test.mjs)
- [tests/rework-tools.test.mjs](../../tests/rework-tools.test.mjs)
- [tests/delivery-review-desk.test.mjs](../../tests/delivery-review-desk.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/continuation.test.mjs](../../tests/continuation.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)

## 逐项记录

### A107 人工验收 · 本机通过

- [x] 核对本机行为。[准入与事务](../../tests/delivery-review.test.mjs)及[工作台](../../tests/delivery-review-desk.test.mjs)覆盖整组回执、交付版本、二次确认、离岗验收、草稿保护及拒绝跨单确认。
- [查看原始验收记录](../../docs/acceptance/M78-M78.md)

### A108 返工与旧稿授权 · 部分验证

- [x] 核对本机行为。[受控旧稿读取](../../tests/rework-tools.test.mjs)验证按需查稿、主动跳过、同事复核、撤权与截断。[本机 HTTP](../../tests/harness.test.mjs)中负责人查稿后求助，补料后交稿并验收，三单共用一个会话，五次受控调用。
- [ ] 继续复验。真实模型的自主选择、输出隐私、输入计费和供应商账单待复验
- [查看原始验收记录](../../docs/acceptance/M78-M78.md)

### A109 跨入口状态与恢复 · 本机通过

- [x] 核对本机行为。[存储](../../tests/delivery-review.test.mjs)、[状态摘要](../../tests/work-status-harness.test.mjs)和[状态卡片](../../tests/work-status-desk.test.mjs)覆盖竞争、短回执、重放、清除、旧表迁移、跨页读取和失败回滚。
- [查看原始验收记录](../../docs/acceptance/M78-M78.md)
