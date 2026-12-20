<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M69 统一插件与工具 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m69.test.mjs](../../tests/m69.test.mjs)
- [tests/entry-consent.test.mjs](../../tests/entry-consent.test.mjs)
- [tests/tool-runtime.test.mjs](../../tests/tool-runtime.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/tool-stream-cleanup.test.mjs](../../tests/tool-stream-cleanup.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)

## 逐项记录

### A88 动态扩展能力 · 本机通过

- [x] 核对本机行为。[m69.test.mjs](../../tests/m69.test.mjs) 动态装配 M55 插件与 M14 技能，受控模型按需选择。M32 回环 MCP 批准前零调用，批准后只执行一次，撤权使旧确认失效。
- 验证边界。外部 MCP 及真实模型选用效果
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
