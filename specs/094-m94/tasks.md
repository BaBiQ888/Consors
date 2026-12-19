<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M94 Token 成本、上下文缓存与模型路由优化 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/route-evaluation.test.mjs](../../tests/route-evaluation.test.mjs)
- [tests/evaluation-service.test.mjs](../../tests/evaluation-service.test.mjs)

## 逐项记录

### A156 同集评测与账单核对 · 部分验证

- [x] 核对本机行为。[模块测试](../../tests/route-evaluation.test.mjs)通过回环模型和受控账单对照。缺例、重复与错配账单被拒，未知金额保持空值。
- [ ] 继续复验。尚无获准真实模型和独立实扣凭证
- [查看原始验收记录](../../docs/acceptance/M94-M94.md)

### A157 缓存范围与命中观测 · 部分验证

- [x] 核对本机行为。[模块测试](../../tests/route-evaluation.test.mjs)中，不同临时办公室使用不同的键，同一员工和前缀可复用提示，冲突用量标未知。
- [ ] 继续复验。供应商真实命中率、数据留存、隔离与成本收益待验证
- [查看原始验收记录](../../docs/acceptance/M94-M94.md)

### A158 模型选择与接收方复核 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/route-evaluation.test.mjs)验证更换端点、审批、凭据或超出预算均在发出前停止，比较命令不请求模型。
- 验证边界。限评测办公室，不改生产模型
- [查看原始验收记录](../../docs/acceptance/M94-M94.md)
