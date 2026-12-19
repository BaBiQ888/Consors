<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M100 开放平台 SDK 2.0、多应用授权与开发者生态 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/open-apps.test.mjs](../../tests/open-apps.test.mjs)
- [tests/open-api.test.mjs](../../tests/open-api.test.mjs)
- [tests/sdk-integration.test.mjs](../../tests/sdk-integration.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)

## 逐项记录

### A174 多应用授权与订阅隔离 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/open-apps.test.mjs)通过真实回环 HTTP 和临时员工库验证两个应用同单号、一个会话、不同交付与订阅，禁止冒用员工和跨应用验收。
- 验证边界。模型端为合成回执，未访问真实供应商
- [查看原始验收记录](../../docs/acceptance/M100-M100.md)

### A175 独立轮换与操作审计 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/open-apps.test.mjs)覆盖运行中独立 API 通过 SIGHUP 轮换，旧凭据被拒，另一应用仍可读，坏配置保留原授权。检查审计隔离与 64 条上限。
- 验证边界。仅进程内观察，非持久合规审计
- [查看原始验收记录](../../docs/acceptance/M100-M100.md)

### A176 v1 兼容与迁移 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/open-apps.test.mjs)核验 v1 并存、凭据隔离、版本及身份检查、只读示例和页面代理拒绝。重开同一临时库，依次回退至 v1 并迁回 v2，交付修订号不变，模型未被重复调用。
- 验证边界。仅限回环 API，无第三方发布或公网部署
- [查看原始验收记录](../../docs/acceptance/M100-M100.md)
