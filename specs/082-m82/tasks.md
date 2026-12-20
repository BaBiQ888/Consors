<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M82 员工自主通信与协商 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/invitation-discovery.test.mjs](../../tests/invitation-discovery.test.mjs)
- [tests/invitation-planner.test.mjs](../../tests/invitation-planner.test.mjs)
- [tests/entry-team.test.mjs](../../tests/entry-team.test.mjs)
- [tests/invitation-protocol.test.mjs](../../tests/invitation-protocol.test.mjs)
- [tests/invitation-runtime.test.mjs](../../tests/invitation-runtime.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)
- [tests/invitation-deadlines.test.mjs](../../tests/invitation-deadlines.test.mjs)
- [tests/invitation-journal.test.mjs](../../tests/invitation-journal.test.mjs)
- [tests/invitation-desk.test.mjs](../../tests/invitation-desk.test.mjs)
- [tests/entry-client.test.mjs](../../tests/entry-client.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)

## 逐项记录

### A122 发现与自主回应 · 本机通过

- [x] 核对本机行为。[同事发现](../../tests/invitation-discovery.test.mjs)、[模型输入](../../tests/invitation-planner.test.mjs)和[团队入口](../../tests/entry-team.test.mjs)验证授权内发现、接单前资料隔离、按状态选择独立交稿或邀请。
- 验证边界。受控响应能验证可选动作与执行边界，真实模型选人效果另测
- [查看原始验收记录](../../docs/acceptance/M82-M82.md)

### A123 协商、合并与改派 · 本机通过

- [x] 核对本机行为。[协议](../../tests/invitation-protocol.test.mjs)和[运行时](../../tests/invitation-runtime.test.mjs)验证并发回应、重复合并、拒绝、提出另案、局部改派、循环拦截与跨项目同人串行。
- 验证边界。跨项目仅核对同一人分别接单，跨单授权转移不在本期范围
- [查看原始验收记录](../../docs/acceptance/M82-M82.md)

### A124 时限、恢复和跨入口进度 · 部分验证

- [x] 核对本机行为。[回应期限](../../tests/invitation-deadlines.test.mjs)、[恢复](../../tests/invitation-journal.test.mjs)、[工作台](../../tests/invitation-desk.test.mjs)和[数据库](../../tests/postgres.test.mjs)覆盖过期、撤权、未知回执、重启、状态与存储。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)邀请已提交、被邀请人正在决策时切换主备，保留一个子单，父单继续等待。
- [ ] 继续复验。真实供应商故障、计费与长期负载待测
- [查看原始验收记录](../../docs/acceptance/M82-M82.md)
