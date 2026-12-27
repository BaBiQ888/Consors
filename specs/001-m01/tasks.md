<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M1 可操作办公室 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/office-seats.test.mjs](../../tests/office-seats.test.mjs)
- [tests/showroom.test.mjs](../../tests/showroom.test.mjs)
- [tests/model.test.mjs](../../tests/model.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/office-interior.test.mjs](../../tests/office-interior.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

## 逐项记录

### A01 首次进入 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 新建空白公司、部门和两名员工，分配工位并切回四人模板，档案互不影响。[档案与存档](../../docs/acceptance/office-appearance.md)、[精细捏脸](../../docs/acceptance/office-face.md)、[照片捏脸](../../docs/acceptance/office-photo.md)、[多角度轮廓](../../docs/acceptance/office-angles.md)、[照片写实](../../docs/acceptance/office-portrait.md)、[体型与表情](../../docs/acceptance/office-performance.md)、[员工声音](../../docs/acceptance/office-speech.md)、[本机克隆与随声动作](../../docs/acceptance/office-voiceprint.md)。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A02 操作办公室 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 和 [model.test.mjs](../../tests/model.test.mjs) 覆盖场景操作和重载。历史计时任务只读，不占用员工，也不触发交付。[档案与存档](../../docs/acceptance/office-appearance.md)、[精细捏脸](../../docs/acceptance/office-face.md)、[照片捏脸](../../docs/acceptance/office-photo.md)、[多角度轮廓](../../docs/acceptance/office-angles.md)、[照片写实](../../docs/acceptance/office-portrait.md)、[体型与表情](../../docs/acceptance/office-performance.md)、[员工声音](../../docs/acceptance/office-speech.md)、[本机克隆与随声动作](../../docs/acceptance/office-voiceprint.md)。 [巡视、交稿对比与面对面交流](../../docs/acceptance/office-patrol.md)。
- 验证边界。触控拖动体验
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A03 观察空闲状态 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 走动中派工立即进入工作状态，猫狗点击有反馈。离线测试结束时网络请求为零。
- 验证边界。长时运行功耗
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
