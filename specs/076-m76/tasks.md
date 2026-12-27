<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M76 统一工作状态与自主决策运行时 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)
- [tests/work-status.test.mjs](../../tests/work-status.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/work-status-duty.test.mjs](../../tests/work-status-duty.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)

## 逐项记录

### A101 跨入口工作状态 · 本机通过

- [x] 核对本机行为。[两库归并](../../tests/work-status.test.mjs)、[双端口](../../tests/unified-sessions.test.mjs)和[工作台定位](../../tests/harness.test.mjs)验证同号分离、计费排除、按执行人查看与根单消失时的提示。 [巡视、交稿对比与面对面交流](../../docs/acceptance/office-patrol.md)。
- [查看原始验收记录](../../docs/acceptance/M76-M76.md)

### A102 授权转派与自主行动 · 部分验证

- [x] 核对本机行为。[转派](../../tests/work-transfer.test.mjs)覆盖六类来源与独立授权。[决策](../../tests/work-loop.test.mjs)证明不同观察可触发直接交付、改派和求助，受控调用按轮记账。
- [ ] 继续复验。真实模型的行动选择、生成内容是否复述敏感资料及供应商账单需另验
- [查看原始验收记录](../../docs/acceptance/M76-M76.md)

### A103 有界读取和决策 · 本机通过

- [x] 核对本机行为。[值班索引](../../tests/work-status-duty.test.mjs)、[自主存储](../../tests/work-status-harness.test.mjs)、[读取清理](../../tests/work-status-desk.test.mjs)及[决策循环](../../tests/work-loop.test.mjs)验证翻页失效、隔离、回滚、取消与停止重复调用。
- [查看原始验收记录](../../docs/acceptance/M76-M76.md)
