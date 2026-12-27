<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M68 员工运行时 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/office-chat.test.mjs](../../tests/office-chat.test.mjs)
- [tests/m68.test.mjs](../../tests/m68.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/session-ui.test.mjs](../../tests/session-ui.test.mjs)
- [tests/session-capacity.test.mjs](../../tests/session-capacity.test.mjs)
- [tests/duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)
- [tests/session-soak.test.mjs](../../tests/session-soak.test.mjs)
- [tests/parallel-runtime.test.mjs](../../tests/parallel-runtime.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/backend-types.test.mjs](../../tests/backend-types.test.mjs)

## 逐项记录

### A87 单员工多任务 · 本机通过

- [x] 核对本机行为。[m68.test.mjs](../../tests/m68.test.mjs) 一人两单共用一个会话，决策互斥，两个受控工具同时等待、逆序返回，正文和回执不串单。 2026-12-19 [专项](../../tests/unified-sessions.test.mjs)验证本机双端口的私聊、会议、返工和自主决策串行，其他员工独立交稿。[会话短测](../../docs/acceptance/iteration-076.md)覆盖 8 人、12,288 个轮次及 4,096 次排队取消。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)、[工位与面对面交流](../../docs/acceptance/office-patrol.md)。
- 验证边界。实际模型提供方并发环境
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
