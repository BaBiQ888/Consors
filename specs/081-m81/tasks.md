<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M81 全业务入口自主化 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/entry-consent.test.mjs](../../tests/entry-consent.test.mjs)
- [tests/entry-query.test.mjs](../../tests/entry-query.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)
- [tests/entry-client.test.mjs](../../tests/entry-client.test.mjs)
- [tests/entry-private.test.mjs](../../tests/entry-private.test.mjs)
- [tests/entry-chat.test.mjs](../../tests/entry-chat.test.mjs)
- [tests/entry-team.test.mjs](../../tests/entry-team.test.mjs)
- [tests/entry-runtime.test.mjs](../../tests/entry-runtime.test.mjs)
- [tests/entry-schedule.test.mjs](../../tests/entry-schedule.test.mjs)
- [tests/m12.test.mjs](../../tests/m12.test.mjs)
- [tests/m35.test.mjs](../../tests/m35.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)
- [tests/head-actions.test.mjs](../../tests/head-actions.test.mjs)
- [tests/office-interaction.test.mjs](../../tests/office-interaction.test.mjs)
- [tests/entry-feedback-ui.test.mjs](../../tests/entry-feedback-ui.test.mjs)
- [tests/delivery-outcome.test.mjs](../../tests/delivery-outcome.test.mjs)

## 逐项记录

### A119 按来源授权并决策 · 本机通过

- [x] 核对本机行为。[逐单授权](../../tests/entry-consent.test.mjs)和[六类来源](../../tests/entry-query.test.mjs)验证不同证据下的行动、同一长期会话与工作台进度。[旧草稿](../../tests/work-transfer.test.mjs)验证旧入口不隐式派工。
- 验证边界。受控模型只验证行动机制，真实模型效果另测
- [查看原始验收记录](../../docs/acceptance/M81-M81.md)

### A120 在原入口验收与采用 · 本机通过

- [x] 核对本机行为。[网页回执](../../tests/entry-client.test.mjs)、[私聊返工](../../tests/entry-private.test.mjs)、[群聊会议](../../tests/entry-chat.test.mjs)、[团队](../../tests/entry-team.test.mjs)和[回环网关](../../tests/entry-runtime.test.mjs)核对来源、验收与采用、预算和权限。
- 验证边界。未覆盖真实多人多设备并发编辑
- [查看原始验收记录](../../docs/acceptance/M81-M81.md)

### A121 周期授权和恢复 · 部分验证

- [x] 核对本机行为。[计划](../../tests/entry-schedule.test.mjs)、[面板](../../tests/entry-team.test.mjs)与[数据库](../../tests/postgres.test.mjs)覆盖授权次数、停止、未决回执、重启、跨页和私有检查点。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)周期计划在途时恢复原入口和未决回执，新进程可查原工单。
- [ ] 继续复验。七天跨日调度和实账待核对
- [查看原始验收记录](../../docs/acceptance/M81-M81.md)
