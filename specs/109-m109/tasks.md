<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M109 经营分析、质量与异常 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-finance.test.mjs](../../tests/company-finance.test.mjs)
- [tests/m19.test.mjs](../../tests/m19.test.mjs)
- [tests/company-operations.test.mjs](../../tests/company-operations.test.mjs)

## 逐项记录

### A193 成本与质量 · 本机通过

- [x] 核对本机行为。[经营报告](../../tests/company-finance.test.mjs)按项目及员工核对实际、估算、未知和质量状态。
- 验证边界。统计范围为本机保留记录
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A194 异常处置 · 本机通过

- [x] 核对本机行为。[预算](../../tests/company-finance.test.mjs)验证两笔等待任务增额后只恢复指定一笔。[原账本](../../tests/duty.test.mjs)覆盖价格未知。
- 验证边界。未使用付费供应商
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
