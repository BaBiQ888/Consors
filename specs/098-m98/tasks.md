<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M98 企业知识库、RAG 与组织知识共享 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/knowledge.test.mjs](../../tests/knowledge.test.mjs)
- [tests/m38.test.mjs](../../tests/m38.test.mjs)

## 逐项记录

### A168 原文版本与授权维护 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/knowledge.test.mjs)覆盖授权维护命令，核对旧版本写入、撤销和删除，查询按空间、公司、员工会话及项目版本裁剪。
- 验证边界。单机 SQLite 旁库，独立备份和恢复
- [查看原始验收记录](../../docs/acceptance/M98-M98.md)

### A169 检索工具和引用复核 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/knowledge.test.mjs)验证员工按需查证，历史只留引用，发送前与在途撤权均阻止采用过期决策，已发请求保留用量。
- 验证边界。无法撤回之前已发送给模型或已交付的内容
- [查看原始验收记录](../../docs/acceptance/M98-M98.md)

### A170 召回、重排与资源约束 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/knowledge.test.mjs)使用三条合成问答前 24 条候选召回 3/3，首位命中从 0/3 提升到 3/3。核对跨语言检索、配额、长行和故障隔离。
- 验证边界。小样本不代表真实企业资料的效果或生产吞吐量
- [查看原始验收记录](../../docs/acceptance/M98-M98.md)
