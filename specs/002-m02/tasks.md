<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M2 单员工真实执行 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/pi.test.mjs](../../tests/pi.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/local-sessions.test.mjs](../../tests/local-sessions.test.mjs)
- [tests/pi-boundary.test.mjs](../../tests/pi-boundary.test.mjs)
- [tests/work-transfer.test.mjs](../../tests/work-transfer.test.mjs)

## 逐项记录

### A04 一名员工真实交付 · 本机通过

- [x] 核对本机行为。[pi.test.mjs](../../tests/pi.test.mjs) 真实执行一次授权读取并记录步骤和用量。[interface.test.mjs](../../tests/interface.test.mjs) 核对编辑后下载正文与失败重试。 2026-12-19 [专项](../../tests/local-sessions.test.mjs)验证私聊取消与排队授权复查。
- 验证边界。真实模型写作质量及用量
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A05 检查隔离 · 本机通过

- [x] 核对本机行为。[pi.test.mjs](../../tests/pi.test.mjs) 分别替换公司、任务、员工、资料编号均拒绝，模型请求为零。界面可补授权或取消。
- 验证边界。范围为单用户公司和任务授权
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
