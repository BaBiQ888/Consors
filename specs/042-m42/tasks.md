<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M42 消息中心 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m42.test.mjs](../../tests/m42.test.mjs)
- [tests/goal-receipts.test.mjs](../../tests/goal-receipts.test.mjs)

## 逐项记录

### A61 消息与审批 · 本机通过

- [x] 核对本机行为。[m42.test.mjs](../../tests/m42.test.mjs) 核对双入口、公司与账号筛选、批量已读和原单定位。退出及会话过期后旧响应无法恢复账号消息。
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
