<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M6 核查与办公室反馈 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/audit.test.mjs](../../tests/audit.test.mjs)
- [tests/duty.test.mjs](../../tests/duty.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/pi-boundary.test.mjs](../../tests/pi-boundary.test.mjs)

## 逐项记录

### A13 同时核查多份资料 · 本机通过

- [x] 核对本机行为。[audit.test.mjs](../../tests/audit.test.mjs) 仅传选中文档，保留空行计数。新增同句跨文件双出处测试，编辑稿件后仍能查看独立摘引。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A14 缺少证据或返回无效指令 · 本机通过

- [x] 核对本机行为。[audit.test.mjs](../../tests/audit.test.mjs) 越界、重复和多工具返回均无稿件，证据不足可原任务续办。[duty.test.mjs](../../tests/duty.test.mjs) 核对无效请求仍计一次。
- 验证边界。真实模型协议和账单
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A15 昼夜与工位提醒 · 本机通过

- [x] 核对本机行为。[audit.test.mjs](../../tests/audit.test.mjs) 核对 6 点、17 点、19 点切换与预算优先级。[interface.test.mjs](../../tests/interface.test.mjs) 切换光照保留任务和工位，点击信封定位交付。
- 验证边界。真机 WebGL 光照
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
