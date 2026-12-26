<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M88 全入口自主执行与统一决策循环深化 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/entry-mode.test.mjs](../../tests/entry-mode.test.mjs)
- [tests/entry-goals.test.mjs](../../tests/entry-goals.test.mjs)
- [tests/entry-feedback-ui.test.mjs](../../tests/entry-feedback-ui.test.mjs)
- [tests/entry-feedback.test.mjs](../../tests/entry-feedback.test.mjs)
- [tests/entry-runtime.test.mjs](../../tests/entry-runtime.test.mjs)
- [tests/loop-parity.test.mjs](../../tests/loop-parity.test.mjs)
- [tests/sdk-integration.test.mjs](../../tests/sdk-integration.test.mjs)
- [tests/office-chat.test.mjs](../../tests/office-chat.test.mjs)

## 逐项记录

### A140 自主优先入口与目标、主管接入 · 本机通过

- [x] 核对本机行为。[方式切换](../../tests/entry-mode.test.mjs)与[目标及主管](../../tests/entry-goals.test.mjs)覆盖自主首选、独立授权、人员资格及旧版降级。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)。
- 验证边界。JSDOM 与受控模型，未实机跨浏览器验证
- [查看原始验收记录](../../docs/acceptance/M88-M88.md)

### A141 来源补证与授权隔离 · 本机通过

- [x] 核对本机行为。[服务端](../../tests/entry-feedback.test.mjs)、[界面](../../tests/entry-feedback-ui.test.mjs)与[协议](../../tests/entry-runtime.test.mjs)核对补证确认、失效、重启及跨协议重放。
- 验证边界。来源内补证限定为主动等待的根单，子单仍由员工后台处理
- [查看原始验收记录](../../docs/acceptance/M88-M88.md)

### A142 跨入口会话、状态与计量一致性 · 本机通过

- [x] 核对本机行为。[十种来源和应用](../../tests/loop-parity.test.mjs)与[SDK](../../tests/sdk-integration.test.mjs)覆盖会话、定向唤醒、计量、停止与撤权。
- 验证边界。未验证真实模型选择、供应商实扣、原生 PostgreSQL 故障或长期负载
- [查看原始验收记录](../../docs/acceptance/M88-M88.md)
