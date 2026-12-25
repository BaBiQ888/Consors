<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M107 项目、会议与经营调度 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-operations.test.mjs](../../tests/company-operations.test.mjs)
- [tests/entry-schedule.test.mjs](../../tests/entry-schedule.test.mjs)

## 逐项记录

### A189 业务衔接 · 本机通过

- [x] 核对本机行为。[原单联调](../../tests/company-operations.test.mjs)验证会议议题、项目派工、补证、返工、逐版验收和来源变化。
- 验证边界。会议材料为合成数据
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A190 计划约束 · 本机通过

- [x] 核对本机行为。[周期](../../tests/entry-schedule.test.mjs)验证每天、工作日、每周、撤销及过期。[对话](../../tests/company-operations.test.mjs)创建及撤销每周计划。
- 验证边界。使用受控时钟，未运行数周
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
