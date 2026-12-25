<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M33 模型中心 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/connection-prices.test.mjs](../../tests/connection-prices.test.mjs)
- [tests/m33.test.mjs](../../tests/m33.test.mjs)
- [tests/model-protocols.test.mjs](../../tests/model-protocols.test.mjs)
- [tests/model-connections.test.mjs](../../tests/model-connections.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/model-provider.test.mjs](../../tests/model-provider.test.mjs)
- [tests/gateway.test.mjs](../../tests/gateway.test.mjs)
- [tests/service-resources.test.mjs](../../tests/service-resources.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/macos-api.test.mjs](../../tests/macos-api.test.mjs)
- [tests/entry-private.test.mjs](../../tests/entry-private.test.mjs)
- [tests/goal-receipts.test.mjs](../../tests/goal-receipts.test.mjs)
- [tests/online-guards.test.mjs](../../tests/online-guards.test.mjs)

## 逐项记录

### A52 多模型路由 · 本机通过

- [x] 核对本机行为。[协议和连接](../../docs/acceptance/model-connections.md) 验证五种协议、首配及员工计费。[m33.test.mjs](../../tests/m33.test.mjs) 两个回环服务验证员工分流、单价、密钥隔离和切换零重发。补上跨来源复用同一密钥的启动拦截，同源多别名仍可用。
- 验证边界。真实供应商账号及账单
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
