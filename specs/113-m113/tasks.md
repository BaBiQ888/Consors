<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M113 后台工作与 Mac 交付 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/m62.test.mjs](../../tests/m62.test.mjs)
- [tests/release-inputs.test.mjs](../../tests/release-inputs.test.mjs)

## 逐项记录

### A203 关窗与退出 · 待开发

- [ ] 核对本机行为。已列入[M113 设计](../../specs/113-m113/plan.md)，暂无实现证据
- [ ] 继续复验。复验关窗、退出、休眠、故障恢复与进程释放
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A204 提醒与文件 · 待开发

- [ ] 核对本机行为。已列入[M113 设计](../../specs/113-m113/plan.md)，暂无实现证据
- [ ] 继续复验。实机核对提醒、补料、交付、取消保存与权限变化
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A205 Mac 安装 · 待开发

- [ ] 核对本机行为。已列入[M113 设计](../../specs/113-m113/plan.md)，暂无实现证据
- [ ] 继续复验。独立验证依赖许可、架构、签名、公证、安装和恢复
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
