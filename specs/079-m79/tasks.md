<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M79 员工长期上下文与记忆系统 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/memory-commands.test.mjs](../../tests/memory-commands.test.mjs)
- [tests/memory-store.test.mjs](../../tests/memory-store.test.mjs)
- [tests/memory-tools.test.mjs](../../tests/memory-tools.test.mjs)
- [tests/memory-desk.test.mjs](../../tests/memory-desk.test.mjs)
- [tests/memory-choice.test.mjs](../../tests/memory-choice.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/rework-tools.test.mjs](../../tests/rework-tools.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)

## 逐项记录

### A110 持续记忆与更正 · 本机通过

- [x] 核对本机行为。[管理界面](../../tests/memory-desk.test.mjs)、[命令](../../tests/memory-commands.test.mjs)和[存储](../../tests/memory-store.test.mjs)核对会话、来源、提议确认、冲突、更正、重启与旧请求拒绝。
- [查看原始验收记录](../../docs/acceptance/M79-M79.md)

### A111 按需查阅与新证据 · 部分验证

- [x] 核对本机行为。[受控决策](../../tests/memory-tools.test.mjs)验证按需读取与跳过、核对新证据、协作重启与双人隔离。[本机 HTTP](../../tests/harness.test.mjs)三单沿用同一会话，提议后独立确认，下一单读取并使用，关闭后不传标题，合计五次受控模型调用。
- [ ] 继续复验。真实供应商的工具选择、复述风险、输入用量和账单仍需复验
- [查看原始验收记录](../../docs/acceptance/M79-M79.md)

### A112 授权与遗忘 · 本机通过

- [x] 核对本机行为。[派工界面](../../tests/memory-choice.test.mjs)、[存储事务](../../tests/memory-store.test.mjs)和[授权撤回](../../tests/memory-commands.test.mjs)覆盖目录限额、按人关闭、版本失效、遗忘后拒绝旧请求、迟到响应与待核账恢复。
- [查看原始验收记录](../../docs/acceptance/M79-M79.md)
