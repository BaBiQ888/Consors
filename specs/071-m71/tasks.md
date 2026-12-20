<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M71 自主规划 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m71.test.mjs](../../tests/m71.test.mjs)
- [tests/employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [tests/service-resources.test.mjs](../../tests/service-resources.test.mjs)
- [tests/parallel-planner.test.mjs](../../tests/parallel-planner.test.mjs)
- [tests/negotiation-planner.test.mjs](../../tests/negotiation-planner.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/work-loop.test.mjs](../../tests/work-loop.test.mjs)
- [tests/delivery-outcome.test.mjs](../../tests/delivery-outcome.test.mjs)

## 逐项记录

### A90 按目标自主决策 · 部分验证

- [x] 核对本机行为。[m71.test.mjs](../../tests/m71.test.mjs) 回环模拟模型依据证据改为求助或复核，目录变更后不再发送已撤工具的旧结果。技能、插件和 MCP 结果进入后续决策记录。[本机复验](../../docs/acceptance/local-follow-up.md)真实本机模型在无效请求后查询名册并改选复核人，未执行技能的虚报回执被拦截。
- [ ] 继续复验。不同目标与证据下的独立规划、证据判断及供应商实账待核对
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
