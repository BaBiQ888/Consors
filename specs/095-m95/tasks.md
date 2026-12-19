<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M95 插件开发框架、生命周期与插件市场 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/plugin-market.test.mjs](../../tests/plugin-market.test.mjs)
- [tests/m55.test.mjs](../../tests/m55.test.mjs)
- [tests/tool-install.test.mjs](../../tests/tool-install.test.mjs)
- [tests/tool-runtime.test.mjs](../../tests/tool-runtime.test.mjs)

## 逐项记录

### A159 插件开发与市场检查 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/plugin-market.test.mjs)复用 API 1 与 2 的解析入口，检查精确依赖、权限、自测、收费限制及市场逐包确认。
- 验证边界。仅支持免费、本地、声明式包
- [查看原始验收记录](../../docs/acceptance/M95-M95.md)

### A160 升级、回退和故障隔离 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/plugin-market.test.mjs)验证升级失败保留旧版，回退需重新授权。依赖停用沿链生效，独立包仍能运行。
- 验证边界。未验证远程分发，离线撤权需连接原服务核对
- [查看原始验收记录](../../docs/acceptance/M95-M95.md)

### A161 按员工和工单复核 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/plugin-market.test.mjs)验证按人及工单复核版本和依赖，跨员工借用、模型决策后撤权和换版均不能执行。
- 验证边界。管理员主动授权，模型不能赋权
- [查看原始验收记录](../../docs/acceptance/M95-M95.md)
