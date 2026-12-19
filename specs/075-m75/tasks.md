<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M75 员工长期记忆与经验沉淀 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/experience-store.test.mjs](../../tests/experience-store.test.mjs)
- [tests/experience-tools.test.mjs](../../tests/experience-tools.test.mjs)
- [tests/experience-runtime.test.mjs](../../tests/experience-runtime.test.mjs)
- [tests/experience-desk.test.mjs](../../tests/experience-desk.test.mjs)
- [tests/decision-adapter.test.mjs](../../tests/decision-adapter.test.mjs)

## 逐项记录

### A98 经验确认 · 本机通过

- [x] 核对本机行为。[界面](../../tests/experience-desk.test.mjs)与[工作单](../../tests/experience-runtime.test.mjs)验证交稿来源、手动确认、采用提议、保存与派工分开、授权名单与调用记录。
- [查看原始验收记录](../../docs/acceptance/M75-M75.md)

### A99 按工作需要查阅 · 部分验证

- [x] 核对本机行为。[工具](../../tests/experience-tools.test.mjs)与[工作树](../../tests/experience-runtime.test.mjs)验证跳过、授权读取后求助、同事隔离与单轮计量。
- [ ] 继续复验。真实模型按需查阅与核实的效果、生成内容的隐私及供应商实际费用
- [查看原始验收记录](../../docs/acceptance/M75-M75.md)

### A100 隔离、遗忘与恢复 · 本机通过

- [x] 核对本机行为。[存储](../../tests/experience-store.test.mjs)与[恢复](../../tests/experience-runtime.test.mjs)验证独立读取、索引、幂等、容量、会话隔离与仅停止关联工作，重启后无重发。
- [查看原始验收记录](../../docs/acceptance/M75-M75.md)
