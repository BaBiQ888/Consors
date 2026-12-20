<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M4 交付与经验 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/review.test.mjs](../../tests/review.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/session-ui.test.mjs](../../tests/session-ui.test.mjs)
- [tests/cover-export.test.mjs](../../tests/cover-export.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)
- [tests/file-versions.test.mjs](../../tests/file-versions.test.mjs)

## 逐项记录

### A08 文件返工和验收 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 第 3 行批注、退回、对比、批准 V2、恢复 V1 为 V4。新增用例核对旧版批准后绘制的标题、PNG 回调和文件名，无外发。 2026-12-19 [专项](../../tests/unified-sessions.test.mjs)验证跨入口复用会话，返工未带入私聊原文。Chrome 在三版正文中批准 V2 后导出[沿用的 V1 封面](../../docs/examples/M4-批准沿用封面-V1.png)，独立解码为 1200 × 512，标题匹配批准版。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A09 重复使用经验 · 本机通过

- [x] 核对本机行为。[review.test.mjs](../../tests/review.test.mjs) 核对偏好来源及第二单引用，其他部门、主动跳过和撤销后的新单均不引用。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
