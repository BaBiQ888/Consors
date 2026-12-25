<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M112 桌面工作区与迁移 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m28.test.mjs](../../tests/m28.test.mjs)
- [tests/storage-recovery.test.mjs](../../tests/storage-recovery.test.mjs)

## 逐项记录

### A200 工作区恢复 · 待开发

- [ ] 核对本机行为。已列入[M112 设计](../../specs/112-m112/plan.md)，暂无实现证据
- [ ] 继续复验。核对页面身份与服务目录配对、原编号和回读确认
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A201 导入公司 · 待开发

- [ ] 核对本机行为。已列入[M112 设计](../../specs/112-m112/plan.md)，暂无实现证据
- [ ] 继续复验。复验多公司、损坏文件、重名与原入口未结单
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A202 升级与回退 · 待开发

- [ ] 核对本机行为。已列入[M112 设计](../../specs/112-m112/plan.md)，暂无实现证据
- [ ] 继续复验。验证停服备份、配对恢复及回执中断
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
