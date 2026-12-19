<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M46 技能进化 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m46.test.mjs](../../tests/m46.test.mjs)

## 逐项记录

### A65 让复盘影响下一单 · 本机通过

- [x] 核对本机行为。[m46.test.mjs](../../tests/m46.test.mjs) 验证已验收来源、手写反馈、两份样例预演、按单勾选及个人与公司范围。切换、停用和回滚均使原计划授权失效。
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
