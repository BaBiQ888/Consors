<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M117 三端日常界面精简 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/daily-surface.test.mjs](../../tests/daily-surface.test.mjs)
- [tests/company-surface.test.mjs](../../tests/company-surface.test.mjs)
- [tests/entry-private.test.mjs](../../tests/entry-private.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)

## 逐项记录

### A215 日常办公 · 部分验证

- [x] 核对本机行为。[日常场景](../../tests/daily-surface.test.mjs)和[旧入口](../../tests/company-surface.test.mjs)验证待办展开、折叠、草稿、四个入口及完整界面切换
- [ ] 继续复验。需复验 Windows 实机缩放、键盘和触控操作
- [查看原始验收记录](../../docs/acceptance/M117-M117.md)

### A216 对话与进度 · 本机通过

- [x] 核对本机行为。[原单](../../tests/entry-private.test.mjs)、[交稿状态](../../tests/work-status-harness.test.mjs)及[工作台](../../tests/work-status-desk.test.mjs)验证原地授权、验收、失败恢复和状态边界
- 验证边界。仅本机服务及受控输入，未调用付费模型
- [查看原始验收记录](../../docs/acceptance/M117-M117.md)

### A217 成果与回访 · 本机通过

- [x] 核对本机行为。[成果](../../tests/daily-surface.test.mjs)和[归档回访](../../tests/entry-private.test.mjs)验证筛选、分页、归档、原单和空状态
- 验证边界。不覆盖外部办公软件和跨设备同步
- [查看原始验收记录](../../docs/acceptance/M117-M117.md)
