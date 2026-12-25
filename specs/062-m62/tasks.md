<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M62 Mac 客户端 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m62.test.mjs](../../tests/m62.test.mjs)
- [tests/business-organization.test.mjs](../../tests/business-organization.test.mjs)

## 逐项记录

### A81 独立 Mac 客户端 · 部分验证

- [x] 核对本机行为。[build-mac.mjs](../../scripts/build-mac.mjs) 在 arm64 构建临时签名应用，严格签名检查、原生自检通过。[m62.test.mjs](../../tests/m62.test.mjs) 受控桥接验证通知开关、来源隔离及更新配置。[本机复验](../../docs/acceptance/local-follow-up.md)临时签名客户端加载离线窗口，关闭后经菜单栏恢复同一个 WebKit 页面。
- [ ] 继续复验。系统通知送达、正式签名安装与更新
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
