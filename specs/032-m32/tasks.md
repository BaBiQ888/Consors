<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M32 工具与应用 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m32.test.mjs](../../tests/m32.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/tool-stream-cleanup.test.mjs](../../tests/tool-stream-cleanup.test.mjs)

## 逐项记录

### A51 工具与应用 · 本机通过

- [x] 核对本机行为。[m32.test.mjs](../../tests/m32.test.mjs) 与 [m32-check.mjs](../../scripts/m32-check.mjs) 实际运行回环 MCP、二次确认及文件落盘。重提已存在的文件只读校验，SHA-256 一致，日历不含收件人或发送动作。
- 验证边界。原生日历客户端手动导入
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
