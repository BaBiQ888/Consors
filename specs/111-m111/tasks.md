<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M111 桌面运行与启动 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m62.test.mjs](../../tests/m62.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/desktop.test.mjs](../../tests/desktop.test.mjs)
- [tests/desktop-mac.test.mjs](../../tests/desktop-mac.test.mjs)

## 逐项记录

### A197 独立启动 · 部分验证

- [x] 核对本机行为。[图形自检](../../tests/desktop-mac.test.mjs)用包内运行时启动办公室，隐藏窗口后读取本地摘录。[受控模型](../../tests/desktop.test.mjs)完成首配与派工
- [ ] 继续复验。待在无开发工具的另一台 Mac 复验安装、服务异常恢复和真实模型
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A198 桌面通信 · 本机通过

- [x] 核对本机行为。[管道测试](../../tests/desktop.test.mjs)验证越权、错版、限额、分块、断连、取消和单次计量。Rust 测试验证窗口来源与错配回执
- 验证边界。受控模型与本机进程，未做长期负载测试
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A199 保留 Web · 本机通过

- [x] 核对本机行为。[双端联调](../../tests/desktop-mac.test.mjs)验证并行运行与退出隔离，[分离启动](../../tests/split.test.mjs)和[传输校验](../../tests/transport-layers.test.mjs)复验浏览器与离线边界
- 验证边界。使用隔离端口，未操作用户的原服务，未做公网或 Windows 验证
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
