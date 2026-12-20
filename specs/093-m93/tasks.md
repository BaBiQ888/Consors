<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M93 可观测性、内存治理、性能分析与告警 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/office-diagnostics.test.mjs](../../tests/office-diagnostics.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/runtime-monitor.test.mjs](../../tests/runtime-monitor.test.mjs)
- [tests/monitor-soak.test.mjs](../../tests/monitor-soak.test.mjs)

## 逐项记录

### A153 按工单定位耗时与错误 · 本机通过

- [x] 核对本机行为。[办公服务](../../tests/office-diagnostics.test.mjs)与[状态界面](../../tests/work-status-desk.test.mjs)验证日志定位、重启更新、旧响应兼容、失败与日志故障隔离。
- 验证边界。未在正式部署环境测试日志收集器
- [查看原始验收记录](../../docs/acceptance/M93-M93.md)

### A154 资源采样与告警恢复 · 本机通过

- [x] 核对本机行为。[有界窗口](../../tests/runtime-monitor.test.mjs)与[告警短测](../../tests/monitor-soak.test.mjs)验证分位、资源、异常去重和恢复，结束时排空队列。
- 验证边界。本机短样本不能作为容量承诺
- [查看原始验收记录](../../docs/acceptance/M93-M93.md)

### A155 连续七天趋势 · 部分验证

- [x] 核对本机行为。[连续观测脚本](../../scripts/monitor-soak.mjs)已完成短测和七天配置中止清理验证。[隔离复验](../../docs/acceptance/local-verification.md)短测 20 秒共 40 批，注入告警后恢复，sevenDays 为 false。[本机复验](../../docs/acceptance/local-follow-up.md)修正末次样本过晚仍报完整的问题，30 秒 60 批 244 轮零错误，拥塞告警恢复。
- [ ] 继续复验。尚无连续七天无缺口的完整数据和趋势复核
- [查看原始验收记录](../../docs/acceptance/M93-M93.md)
