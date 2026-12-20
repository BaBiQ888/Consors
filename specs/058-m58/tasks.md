<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M58 桌面操作 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m58.test.mjs](../../tests/m58.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

## 逐项记录

### A77 本机文稿交付 · 部分验证

- [x] 核对本机行为。[m58.test.mjs](../../tests/m58.test.mjs) 实际写入并读回 Word、Excel 和纯文本。拒绝覆盖、过期或重放，打开须另行确认，替身校验应用和路径。[隔离复验](../../docs/acceptance/local-verification.md)用本机交付接口打开 Word 和 Excel 样例，拒绝重复授权，系统文本转换核对 Word 正文。
- [ ] 继续复验。原生编辑接口超时，Word 与 Excel 编辑、分页和字体待确认
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
