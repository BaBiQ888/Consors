<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M55 插件中心 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m55.test.mjs](../../tests/m55.test.mjs)

## 逐项记录

### A74 第三方插件安装与授权 · 本机通过

- [x] 核对本机行为。[m55.test.mjs](../../tests/m55.test.mjs) 校验 SDK 自检、示例、版本及权限。安装、升级和单次运行分别确认，拒绝重放及撤权后使用旧结果。
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
