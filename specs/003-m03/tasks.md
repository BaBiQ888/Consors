<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M3 团队协作 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/project.test.mjs](../../tests/project.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)
- [tests/local-sessions.test.mjs](../../tests/local-sessions.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)
- [tests/entry-chat.test.mjs](../../tests/entry-chat.test.mjs)

## 逐项记录

### A06 主管组织协作 · 本机通过

- [x] 核对本机行为。[project.test.mjs](../../tests/project.test.mjs) 秘书摘录、主管分工、编辑交稿、设计师按标题交接。任务编号与输入对应，汇报关系不变。 2026-12-19 [专项](../../tests/duty-concurrency.test.mjs)验证编辑与设计师分阶段共用员工调度器。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A07 项目讨论与决策 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 和 [project.test.mjs](../../tests/project.test.mjs) 验证新会议无台词，留言不代答，仅匹配的模型回执生成发言，同一决策只派一次。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)。
- 验证边界。真实上游回复质量
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
