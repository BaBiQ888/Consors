<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M53 上下文引擎 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m53.test.mjs](../../tests/m53.test.mjs)

## 逐项记录

### A72 受预算的上下文压缩 · 本机通过

- [x] 核对本机行为。[m53.test.mjs](../../tests/m53.test.mjs) 定位第 2、4、6 行，估算从 253 降至 51 Token。低预算提示遗漏，输入、员工、权限、公司变更和过期均校验。
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
