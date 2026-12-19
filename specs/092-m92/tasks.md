<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M92 异步任务队列、调度公平性与并发治理 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/session-fairness.test.mjs](../../tests/session-fairness.test.mjs)
- [tests/duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/scheduler-leases.test.mjs](../../tests/scheduler-leases.test.mjs)
- [tests/wake-integrity.test.mjs](../../tests/wake-integrity.test.mjs)
- [tests/runtime-harness.test.mjs](../../tests/runtime-harness.test.mjs)

## 逐项记录

### A151 公司和员工公平轮转 · 本机通过

- [x] 核对本机行为。[排队](../../tests/session-fairness.test.mjs)与[跨入口](../../tests/unified-sessions.test.mjs)验证公司和员工轮转、积压时低频工作、同人互斥和分级背压。
- 验证边界。本机有限负载，未覆盖生产到达率
- [查看原始验收记录](../../docs/acceptance/M92-M92.md)

### A152 排队到期、取消与接管 · 本机通过

- [x] 核对本机行为。[排队租约](../../tests/scheduler-leases.test.mjs)验证超时重取、迟到回调拦截、退避、停止清理与不重发。[内核](../../tests/runtime-harness.test.mjs)核对已发请求的恢复边界。
- 验证边界。接管限定单写服务的未开始轮次，多进程恢复另见 A150
- [查看原始验收记录](../../docs/acceptance/M92-M92.md)
