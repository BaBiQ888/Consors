<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M108 办公应用与外部交付 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-office.test.mjs](../../tests/company-office.test.mjs)
- [tests/m97.test.mjs](../../tests/m97.test.mjs)
- [tests/m37.test.mjs](../../tests/m37.test.mjs)
- [tests/m96.test.mjs](../../tests/m96.test.mjs)

## 逐项记录

### A191 工具交付 · 本机通过

- [x] 核对本机行为。[办公工具](../../tests/company-office.test.mjs)核对环境、单人单次授权、文件生成和目标变化。
- 验证边界。模拟环境状态，未实机控制桌面
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A192 回执核账 · 本机通过

- [x] 核对本机行为。[回执](../../tests/company-office.test.mjs)验证已发未明阻断、拒绝、重启、旧库和跨公司隔离。
- 验证边界。临时 SQLite，未向真实账号发送
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
