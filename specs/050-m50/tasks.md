<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M50 持久工作区 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m50.test.mjs](../../tests/m50.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

## 逐项记录

### A69 跨任务使用同一工作区 · 本机通过

- [x] 核对本机行为。[m50.test.mjs](../../tests/m50.test.mjs) 验证 SQLite 重开与离线读回、恢复旧版、拒绝冲突和隔离公司。受控运行仅传选定输入并检查依赖版本。[隔离复验](../../docs/acceptance/local-verification.md)在工作区重开后用 Python 容器只读所选报告，核对字节数、回写、重放和版本冲突。
- 验证边界。实际容器使用内置 1.0.0 统计依赖
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
