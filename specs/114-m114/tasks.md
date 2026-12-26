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

### A206 Windows 安装 · 部分验证

- [x] 核对本机行为。[Windows 包检查](../../tests/desktop-windows.test.mjs)与解包逐文件核对
- [ ] 继续复验。Windows Server 已验证安装、占用拒绝、同版覆盖、卸载和合成文件保留。Windows 11、缺运行时与签名待测
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A207 宿主兼容 · 部分验证

- [x] 核对本机行为。[宿主](../../desktop/src/windows.rs)交叉编译，[提醒及文件名](../../desktop/src/windows_rules.rs)规则、两端桌面协议与 Windows Server 图形自检通过
- [ ] 继续复验。Windows 11 输入、托盘、通知、路径和进程退出待测
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A208 业务一致 · 部分验证

- [x] 核对本机行为。[图形自检](../../desktop/web/verify.ts)在 Mac 和 Windows Server 完成合成工单，Mac 复验期间 Web 独立运行
- [ ] 继续复验。Windows 11、Mac、Web 三端补料、撤权、原单、费用和验收对照未完成
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
