<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M37 应用交付 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m37.test.mjs](../../tests/m37.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 逐项记录

### A56 应用交付 · 部分验证

- [x] 核对本机行为。[m37.test.mjs](../../tests/m37.test.mjs) 解析 EML 和 ICS，检查指定仓库议题筛选、群投递预览及 SQLite 去重。飞书两种状态字段冲突时重新授权也不会重发。[部署复验](../../docs/acceptance/deployment-follow-up.md)独立解析器回读中文草稿与闰日日程，系统可预览全天日程。公开空仓库议题列表只读一次，异常执行也会用掉确认。
- [ ] 继续复验。授权仓库非空议题、飞书与企业微信实际投递、原生邮件与日历导入
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
