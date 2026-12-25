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

## 逐项记录

### A197 独立启动 · 待开发

- [ ] 核对本机行为。已列入[M111 设计](../../specs/111-m111/plan.md)，暂无实现证据
- [ ] 继续复验。在干净 Mac 上验证随包运行时、重复启动和失败恢复
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A198 桌面通信 · 待开发

- [ ] 核对本机行为。已列入[M111 设计](../../specs/111-m111/plan.md)，暂无实现证据
- [ ] 继续复验。补齐桌面通道、旧版隔离和异常进程实测
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A199 保留 Web · 待开发

- [ ] 核对本机行为。已列入[M111 设计](../../specs/111-m111/plan.md)，暂无实现证据
- [ ] 继续复验。原 Web 占用默认端口时同时启动桌面，分别验证使用和退出
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
