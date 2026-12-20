<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M8 员工 AI 设置与自主处理 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/agent.test.mjs](../../tests/agent.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/session-ui.test.mjs](../../tests/session-ui.test.mjs)
- [tests/pi-boundary.test.mjs](../../tests/pi-boundary.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)

## 逐项记录

### A19 员工 AI 设置 · 本机通过

- [x] 核对本机行为。[agent.test.mjs](../../tests/agent.test.mjs) 核对公司默认、指定模型和仅限本地，改档和恢复后保留个人提示词与权限。
- 验证边界。真实服务的模型可用性
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A20 自主选择工具 · 本机通过

- [x] 核对本机行为。[agent.test.mjs](../../tests/agent.test.mjs) 覆盖工具授权与检查。[interface.test.mjs](../../tests/interface.test.mjs) 验证自主处理走模型，建议转入团队任务不沿用旧资料授权。
- 验证边界。真实模型工具选择质量
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A21 模型与预算 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 核对发言、写稿、返工的实际请求参数。[agent.test.mjs](../../tests/agent.test.mjs) 验证只扣一次、越权工具与越界参数被拒。
- 验证边界。真实账单
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
