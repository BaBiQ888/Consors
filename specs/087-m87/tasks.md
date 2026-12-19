<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M87 真实模型接入验证与自主行为评测平台 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/evaluation-service.test.mjs](../../tests/evaluation-service.test.mjs)
- [tests/evaluation-score.test.mjs](../../tests/evaluation-score.test.mjs)
- [tests/evaluation-integration.test.mjs](../../tests/evaluation-integration.test.mjs)
- [tests/evaluation-office.test.mjs](../../tests/evaluation-office.test.mjs)
- [tests/evaluation-viewer.test.mjs](../../tests/evaluation-viewer.test.mjs)

## 逐项记录

### A137 真实接入安全与对账 · 部分验证

- [x] 核对本机行为。[真实路径契约](../../tests/evaluation-service.test.mjs)以回环 HTTP 替身验证别名与密钥隔离、接收方、预算、未知用量及逐轮估价。
- [ ] 继续复验。未配置获准的真实模型，未验证供应商实际工具选择、用量与实扣
- [查看原始验收记录](../../docs/acceptance/M87-M87.md)

### A138 员工自主行为评测 · 本机通过

- [x] 核对本机行为。[评分](../../tests/evaluation-score.test.mjs)、[命令行](../../tests/evaluation-integration.test.mjs)和[员工执行](../../tests/evaluation-office.test.mjs)验证证据、交付、求助、复核与隐私标记。
- 验证边界。限定三种合成场景、受控决策和短句格式，不证明真实自主能力
- [查看原始验收记录](../../docs/acceptance/M87-M87.md)

### A139 脱敏报告与资源治理 · 本机通过

- [x] 核对本机行为。[隔离运行](../../tests/evaluation-office.test.mjs)验证停止、取消、回执与监听器回收。[离线报告](../../tests/evaluation-viewer.test.mjs)验证双报告、逐笔明细、异常拒绝与清除。
- 验证边界。内存 SQLite 与 JSDOM，未覆盖真实浏览器兼容性和长期并发压力
- [查看原始验收记录](../../docs/acceptance/M87-M87.md)
