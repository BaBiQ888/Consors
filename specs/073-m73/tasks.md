<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M73 多人并行复核 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/parallel-runtime.test.mjs](../../tests/parallel-runtime.test.mjs)
- [tests/parallel-messages.test.mjs](../../tests/parallel-messages.test.mjs)
- [tests/parallel-planner.test.mjs](../../tests/parallel-planner.test.mjs)
- [tests/parallel-desk.test.mjs](../../tests/parallel-desk.test.mjs)
- [tests/negotiation-planner.test.mjs](../../tests/negotiation-planner.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)

## 逐项记录

### A92 本地多人复核 · 本机通过

- [x] 核对本机行为。[工作台](../../tests/parallel-desk.test.mjs)和本机浏览器跑通书店示例。三人共 8 轮，两份回复各有对应问题与原文行号，负责人已交稿。
- [查看原始验收记录](../../docs/acceptance/M73-M73.md)

### A93 模型按需选择多人复核 · 部分验证

- [x] 核对本机行为。[规划](../../tests/parallel-planner.test.mjs)和[运行](../../tests/parallel-runtime.test.mjs)用受控模型选择两位同事，确认两个请求同时在途，逆序回复的五轮用量逐笔记录。
- [ ] 继续复验。真实模型按不同材料选择同事的效果、供应商用量和实际费用核对
- [查看原始验收记录](../../docs/acceptance/M73-M73.md)

### A94 部分回信和恢复 · 本机通过

- [x] 核对本机行为。[消息](../../tests/parallel-messages.test.mjs)和[运行](../../tests/parallel-runtime.test.mjs)核对部分回信后重启、等待时处理另一单、撤权、重放、异常原文引用与未决回执。
- [查看原始验收记录](../../docs/acceptance/M73-M73.md)
