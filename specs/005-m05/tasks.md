<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M5 持续运行 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/duty.test.mjs](../../tests/duty.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)
- [tests/duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)
- [tests/ledger-history-ui.test.mjs](../../tests/ledger-history-ui.test.mjs)
- [tests/ledger-history.test.mjs](../../tests/ledger-history.test.mjs)

## 逐项记录

### A10 关页与恢复 · 本机通过

- [x] 核对本机行为。[duty.test.mjs](../../tests/duty.test.mjs) 回环请求断开后重开数据库可收稿。[interface.test.mjs](../../tests/interface.test.mjs) 重连后简报、文件与消费记录一致，未重复交付。 2026-12-19 [专项](../../tests/ledger-performance.test.mjs)验证 2 万笔回执的增量与旧版兼容。[历史翻页](../../tests/ledger-history.test.mjs)的 20,001 条样本仅取 20 条摘要，不触发收件。
- 验证边界。依赖本机值班服务持续运行
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A11 预算不足或工具失败 · 本机通过

- [x] 核对本机行为。[duty.test.mjs](../../tests/duty.test.mjs) 公司和项目分别预留，超额暂停。模拟封面失败后保留正文和用量，重启只续封面。[前端用例](../../tests/ledger-history-ui.test.mjs)验证简报按页展示和完整费用汇总。
- 验证边界。真实供应商费用核对
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A12 复测第一单业务 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 按首单原指令运行本地 Pi，生成正文、封面标题与画布，返工后下载获批 V2。[project.test.mjs](../../tests/project.test.mjs) 新增四种缺案例或出处的求助与补交用例。Chrome 根据有出处的内部实测记录完成首单，批注后批准[正文 V2](../../docs/examples/M5-首单复验正文-V2.md)，下载并解码[同标题封面 V2](../../docs/examples/M5-首单复验封面-V2.png)。缺案例时求助。
- 验证边界。外部案例与公开发布适用性仍须人工核实
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
