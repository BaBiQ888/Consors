<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M16 智能会议 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m16.test.mjs](../../tests/m16.test.mjs)
- [tests/office-interior.test.mjs](../../tests/office-interior.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/local-sessions.test.mjs](../../tests/local-sessions.test.mjs)
- [tests/ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)
- [tests/project.test.mjs](../../tests/project.test.mjs)
- [tests/entry-chat.test.mjs](../../tests/entry-chat.test.mjs)

## 逐项记录

### A35 智能会议 · 本机通过

- [x] 核对本机行为。[m16.test.mjs](../../tests/m16.test.mjs) 检查按题授权、撤权、暂停、回执和派工去重。[local-sessions.test.mjs](../../tests/local-sessions.test.mjs) 核对按人登记，离线不代答。见[员工声音](../../docs/acceptance/office-speech.md)、[本机克隆与随声动作](../../docs/acceptance/office-voiceprint.md)。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)。
- 验证边界。真实上游中断后的费用
- [查看原始验收记录](../../docs/acceptance/M12-M23.md)
