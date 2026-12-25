<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M114 Windows 兼容 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/release-inputs.test.mjs](../../tests/release-inputs.test.mjs)

## 逐项记录

### A206 Windows 安装 · 待开发

- [ ] 核对本机行为。已列入[M114 设计](../../specs/114-m114/plan.md)，暂无实现证据
- [ ] 继续复验。在 Windows x64 验证运行时、签名安装和卸载
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A207 宿主兼容 · 待开发

- [ ] 核对本机行为。已列入[M114 设计](../../specs/114-m114/plan.md)，暂无实现证据
- [ ] 继续复验。覆盖两端权限拒绝、进程退出及平台专属路径
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A208 业务一致 · 待开发

- [ ] 核对本机行为。已列入[M114 设计](../../specs/114-m114/plan.md)，暂无实现证据
- [ ] 继续复验。分别记录三端实际结果及未覆盖的系统版本
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
