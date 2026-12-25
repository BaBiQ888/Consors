<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M105 知识、记忆与资料访问 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-knowledge.test.mjs](../../tests/company-knowledge.test.mjs)
- [tests/knowledge.test.mjs](../../tests/knowledge.test.mjs)

## 逐项记录

### A185 资料授权 · 本机通过

- [x] 核对本机行为。[资料授权](../../tests/company-knowledge.test.mjs)核对部门名单、期限、会话、读者变化和旧库写入回滚。
- 验证边界。本机知识服务与合成资料
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A186 隐私隔离 · 本机通过

- [x] 核对本机行为。[项目隔离](../../tests/company-knowledge.test.mjs)验证换项目、换人、换版与重授。[个人资料](../../tests/entry-consent.test.mjs)核对本人引用。
- 验证边界。不能撤回已发出的内容
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
