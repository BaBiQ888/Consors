<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M29 后台团队 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m29.test.mjs](../../tests/m29.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)
- [tests/ledger-history.test.mjs](../../tests/ledger-history.test.mjs)
- [tests/work-status-duty.test.mjs](../../tests/work-status-duty.test.mjs)

## 逐项记录

### A48 后台团队 · 本机通过

- [x] 核对本机行为。[m29.test.mjs](../../tests/m29.test.mjs) 本机 SQLite 验证独立成员并行、关页后只收一单、重启复用和未确认步骤拦截。修复后台票据随原材料、名单、员工配置或版本引用变化的问题。[翻页验证](../../tests/ledger-history.test.mjs)覆盖后台状态变化与预留转实账。
- 验证边界。真实上游中断与账单核对
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
