<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M83 统一工具与插件生态 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/tool-directory.test.mjs](../../tests/tool-directory.test.mjs)
- [tests/tool-runtime.test.mjs](../../tests/tool-runtime.test.mjs)
- [tests/memory-tools.test.mjs](../../tests/memory-tools.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/rework-tools.test.mjs](../../tests/rework-tools.test.mjs)
- [tests/invitation-runtime.test.mjs](../../tests/invitation-runtime.test.mjs)
- [tests/tool-install.test.mjs](../../tests/tool-install.test.mjs)
- [tests/tool-revisions.test.mjs](../../tests/tool-revisions.test.mjs)
- [tests/entry-consent.test.mjs](../../tests/entry-consent.test.mjs)
- [tests/entry-team.test.mjs](../../tests/entry-team.test.mjs)
- [tests/tool-transport.test.mjs](../../tests/tool-transport.test.mjs)
- [tests/tool-desk.test.mjs](../../tests/tool-desk.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)

## 逐项记录

### A125 统一目录与决策 · 本机通过

- [x] 核对本机行为。[替换测试](../../tests/tool-directory.test.mjs)、[决策与工具回执](../../tests/tool-runtime.test.mjs)验证注册、同名冲突、员工隔离、技能无法扩权及按观察改变决策。
- 验证边界。两种进程内提供方与受控响应，真实模型选择质量另验
- [查看原始验收记录](../../docs/acceptance/M83-M83.md)

### A126 安装、更新与回退 · 本机通过

- [x] 核对本机行为。[插件中心](../../tests/tool-install.test.mjs)、[技能市场](../../tests/tool-revisions.test.mjs)、[原入口](../../tests/entry-consent.test.mjs)和[团队派工](../../tests/entry-team.test.mjs)验证安装、按人授权、更新、回退、停用与旧选择清除。
- 验证边界。跨页使用合成事件，真实浏览器并发与配额仍需复验
- [查看原始验收记录](../../docs/acceptance/M83-M83.md)

### A127 外部操作与恢复 · 部分验证

- [x] 核对本机行为。[传输层](../../tests/tool-transport.test.mjs)、[回环调用](../../tests/m69.test.mjs)、[审批明细](../../tests/tool-desk.test.mjs)和[数据库](../../tests/postgres.test.mjs)验证凭据、逐次审批、超时、截断、迟到回执和重启。[隔离复验](../../docs/acceptance/local-verification.md)补测共享员工库、双进程争锁、断流接管和未决回执。[本机复验](../../docs/acceptance/local-follow-up.md)审批后外部调用回执未到，重启或切库后仅保留未决记录，已结算模型用量不变。
- [ ] 继续复验。真实外部回执、账单及长期占用待测
- [查看原始验收记录](../../docs/acceptance/M83-M83.md)
