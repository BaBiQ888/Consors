<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M112 桌面工作区与迁移 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/desktop-workspace.test.mjs](../../tests/desktop-workspace.test.mjs)
- [tests/desktop.test.mjs](../../tests/desktop.test.mjs)
- [tests/desktop-mac.test.mjs](../../tests/desktop-mac.test.mjs)
- [tests/m28.test.mjs](../../tests/m28.test.mjs)
- [tests/storage-recovery.test.mjs](../../tests/storage-recovery.test.mjs)

## 逐项记录

### A200 工作区恢复 · 本机通过

- [x] 核对本机行为。[工作区复验](../../tests/desktop-workspace.test.mjs)移动服务后按原编号收取交稿，[实机自检](../../tests/desktop-mac.test.mjs)恢复页面身份，[受控派工](../../tests/desktop.test.mjs)核对费用
- 验证边界。合成工作区与临时运行目录，未用真实公司或计费服务
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A201 导入公司 · 本机通过

- [x] 核对本机行为。[图形自检](../../desktop/web/verify.ts)在应用中预览 Web 格式文件、确认同名副本，[导入测试](../../tests/desktop-workspace.test.mjs)验证权限清理、损坏和超限
- 验证边界。使用当前 v1 导出文件，未覆盖全部历史版本和外部手工编辑的存档
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A202 升级与回退 · 部分验证

- [x] 核对本机行为。[备份与回退](../../tests/desktop-workspace.test.mjs)检查写冲突、空间预检、权限不足、损坏、错版、缺库与中断目录，[受控模型](../../tests/desktop.test.mjs)恢复后仍只计量一次
- [ ] 继续复验。空间不足与升级中断使用故障样本，待在独立磁盘复验真实写满、断电和跨版本安装
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
