<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M47 执行观测 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m47.test.mjs](../../tests/m47.test.mjs)
- [tests/automation.test.mjs](../../tests/automation.test.mjs)

## 逐项记录

### A66 追踪交付与费用 · 本机通过

- [x] 核对本机行为。[m47.test.mjs](../../tests/m47.test.mjs) 验证费用分类、去重、重试、耗时与异常筛选，本地摘录不计模型用量。[automation.test.mjs](../../tests/automation.test.mjs) 导出三条关联链路，报告不含正文、网址或公司名。
- 验证边界。真实供应商账单对照
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
