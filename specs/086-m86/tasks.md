<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M86 开放平台与 SDK · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/open-api.test.mjs](../../tests/open-api.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/architecture.test.mjs](../../tests/architecture.test.mjs)
- [tests/open-work.test.mjs](../../tests/open-work.test.mjs)
- [tests/sdk-integration.test.mjs](../../tests/sdk-integration.test.mjs)
- [tests/sdk.test.mjs](../../tests/sdk.test.mjs)

## 逐项记录

### A134 API 身份范围与兼容 · 本机通过

- [x] 核对本机行为。[网关](../../tests/open-api.test.mjs)验证版本、管理员绑定、拒绝页面凭据、额外字段、跨范围请求、超限和脱敏错误。[传输](../../tests/transport-layers.test.mjs)核对页面调用边界。
- 验证边界。单应用本机委托，未验证公网或多租户身份提供方
- [查看原始验收记录](../../docs/acceptance/M86-M86.md)

### A135 工作生命周期与隔离 · 本机通过

- [x] 核对本机行为。[员工命令](../../tests/open-work.test.mjs)验证旧单隔离、版本缓存和重复提交。[本机联调](../../tests/sdk-integration.test.mjs)覆盖原会话、同一状态、审批、撤权、补料及账本。[员工库](../../tests/employee-postgres.test.mjs)在 PGlite 兼容引擎上验证同号重放、状态与跨应用隔离。
- 验证边界。人工确认由受信应用采集。未在原生 PostgreSQL 运行本轮新增命令
- [查看原始验收记录](../../docs/acceptance/M86-M86.md)

### A136 SDK 恢复与替换 · 本机通过

- [x] 核对本机行为。[SDK](../../tests/sdk.test.mjs)验证有限轮询、中止、读写上限和日志。[独立应用](../../examples/open-work.mjs)经本机联调验证断线恢复与更换受控模型。
- 验证边界。两个模型别名使用同一受控提供方。未验证真实模型质量或生产长时间负载
- [查看原始验收记录](../../docs/acceptance/M86-M86.md)
