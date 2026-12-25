<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M110 界面精简与全业务验收 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/business-catalog.test.mjs](../../tests/business-catalog.test.mjs)
- [tests/business-conversation.test.mjs](../../tests/business-conversation.test.mjs)
- [tests/business-management.test.mjs](../../tests/business-management.test.mjs)
- [tests/business-execution.test.mjs](../../tests/business-execution.test.mjs)
- [tests/business-projects.test.mjs](../../tests/business-projects.test.mjs)
- [tests/business-files.test.mjs](../../tests/business-files.test.mjs)
- [tests/business-organization.test.mjs](../../tests/business-organization.test.mjs)
- [tests/business-resources.test.mjs](../../tests/business-resources.test.mjs)
- [tests/business-browsing.test.mjs](../../tests/business-browsing.test.mjs)
- [tests/company-assistant.test.mjs](../../tests/company-assistant.test.mjs)
- [tests/company-operations.test.mjs](../../tests/company-operations.test.mjs)
- [tests/company-surface.test.mjs](../../tests/company-surface.test.mjs)
- [tests/goals-coverage.test.mjs](../../tests/goals-coverage.test.mjs)
- [tests/company-online.test.mjs](../../tests/company-online.test.mjs)
- [tests/online-guards.test.mjs](../../tests/online-guards.test.mjs)

## 逐项记录

### A195 入口收敛 · 本机通过

- [x] 核对本机行为。[精简导航](../../tests/company-surface.test.mjs)验证四个日常入口、离线、键盘和完整模式。[目录校验](../../tests/business-catalog.test.mjs)逐项核对 59 个模块的动作和专用工具。
- 验证边界。保留专用编辑、维护和诊断
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A196 整体验收 · 本机通过

- [x] 核对本机行为。[空公司](../../tests/company-assistant.test.mjs)与[已有公司](../../tests/company-operations.test.mjs)在构建页完成管理、派工、跟进、交付和追溯。[异常与成果](../../tests/company-surface.test.mjs)保留根单。
- 验证边界。模拟浏览器、受控模型和本机服务
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
