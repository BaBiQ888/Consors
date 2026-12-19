<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M30 模型验收 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m30.test.mjs](../../tests/m30.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 逐项记录

### A49 模型验收 · 部分验证

- [x] 核对本机行为。[m30.test.mjs](../../tests/m30.test.mjs) 受控 HTTP 核对逐项授权、通知关键字、缺料求助与只引用第 3 行。核账、拒绝错引、取消和断线不重发均通过。
- [ ] 继续复验。真实模型输出、工具调用兼容性与供应商扣费
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
