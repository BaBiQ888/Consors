<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M70 员工通信 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m70.test.mjs](../../tests/m70.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/parallel-messages.test.mjs](../../tests/parallel-messages.test.mjs)
- [tests/negotiation-protocol.test.mjs](../../tests/negotiation-protocol.test.mjs)

## 逐项记录

### A89 员工主动协作 · 本机通过

- [x] 核对本机行为。[m70.test.mjs](../../tests/m70.test.mjs) 双单三人协作复用三个会话，重放不重复派单。同毫秒多级消息按请求、接收、回复展示。[harness.test.mjs](../../tests/harness.test.mjs) 验证两人复核后交稿。[本机复验](../../docs/acceptance/local-follow-up.md)离线真实模型在岗位和技能交换后改选另一位同事，分别在两次独立实验中完成一次派单、回复和交稿。
- 验证边界。仅覆盖指定本机模型与资料，其他配置的稳定性需另测
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
