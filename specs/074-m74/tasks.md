<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M74 员工自主协商与动态任务拆解 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/negotiation-protocol.test.mjs](../../tests/negotiation-protocol.test.mjs)
- [tests/negotiation-planner.test.mjs](../../tests/negotiation-planner.test.mjs)
- [tests/negotiation-runtime.test.mjs](../../tests/negotiation-runtime.test.mjs)
- [tests/negotiation-desk.test.mjs](../../tests/negotiation-desk.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)

## 逐项记录

### A95 协商、改派和交付 · 本机通过

- [x] 核对本机行为。[工作台](../../tests/negotiation-desk.test.mjs)和浏览器跑通两版分工，只改派预约名额。初稿和确认相同、缺失确认时由[规划测试](../../tests/negotiation-planner.test.mjs)分别验证首版交稿和求助。
- [查看原始验收记录](../../docs/acceptance/M74-M74.md)

### A96 按反馈动态拆解 · 部分验证

- [x] 核对本机行为。[分工协议](../../tests/negotiation-protocol.test.mjs)和[受控运行](../../tests/negotiation-runtime.test.mjs)验证按建议换人、第三版新增分项、拦截提前交稿和逐次计量。
- [ ] 继续复验。真实模型面对不同目标的主动拆解、意见取舍与供应商实际费用
- [查看原始验收记录](../../docs/acceptance/M74-M74.md)

### A97 改派后的恢复和隔离 · 本机通过

- [x] 核对本机行为。[恢复与隔离](../../tests/negotiation-runtime.test.mjs)在改派入队后停服，重启只续办改派项。已验证异常版本、伪回信、错误原文引用、撤权、重放和模型回执不明时不重发。
- [查看原始验收记录](../../docs/acceptance/M74-M74.md)
