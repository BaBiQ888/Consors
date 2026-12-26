<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M48 模型决策 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m69.test.mjs](../../tests/m69.test.mjs)
- [tests/workflow.test.mjs](../../tests/workflow.test.mjs)

## 逐项记录

### A67 调整执行计划 · 本机通过

- [x] 核对本机行为。页面决策循环已退役，由 M71 自主工作单承担。[m69.test.mjs](../../tests/m69.test.mjs) 验证按行核算 24 + 8 合计 32 席，合计行、单位不一致、重复和越界行号均拒绝；自主单的限轮、求助补料和交付由 M68–M78 的用例覆盖。
- 验证边界。合计行与明细冲突的自动检测未移植；真实模型选用工具及计费
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
