<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M25 行业模板 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m25.test.mjs](../../tests/m25.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 逐项记录

### A44 行业模板 · 本机通过

- [x] 核对本机行为。[m25.test.mjs](../../tests/m25.test.mjs) 五份首单分别按默认和跨部门名单交付，空白公司无预置单。[first-order.test.mjs](../../tests/first-order.test.mjs) 验证独立建司、预览可编辑与授权前零执行。
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
