<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M72 持久化运行 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m72.test.mjs](../../tests/m72.test.mjs)
- [tests/harness.test.mjs](../../tests/harness.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/session-capacity.test.mjs](../../tests/session-capacity.test.mjs)
- [tests/session-soak.test.mjs](../../tests/session-soak.test.mjs)
- [tests/parallel-runtime.test.mjs](../../tests/parallel-runtime.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)
- [tests/experience-store.test.mjs](../../tests/experience-store.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/work-status-harness.test.mjs](../../tests/work-status-harness.test.mjs)
- [tests/backend-types.test.mjs](../../tests/backend-types.test.mjs)

## 逐项记录

### A91 后台执行与恢复 · 本机通过

- [x] 核对本机行为。[m72.test.mjs](../../tests/m72.test.mjs) 覆盖进程中断、重启续办、去重与未知回执暂停。另经回环 HTTP 提交后关闭连接，再放行首轮受控模型响应，无前端请求即完成第二轮，重连取回 36 席，重提仍为两轮。 2026-12-19 [专项](../../tests/unified-sessions.test.mjs)验证内联会话迁移、重启和级联删除。[持续检查](../../tests/session-soak.test.mjs)验证临时库、监听器清理和退出。
- 验证边界。独立浏览器关页与真实付费方对账
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
