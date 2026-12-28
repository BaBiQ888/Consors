<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M9 办公室与员工日常 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/office-interior.test.mjs](../../tests/office-interior.test.mjs)
- [tests/showroom.test.mjs](../../tests/showroom.test.mjs)
- [tests/office-floor.test.mjs](../../tests/office-floor.test.mjs)
- [tests/rooms.test.mjs](../../tests/rooms.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/office-appearance.test.mjs](../../tests/office-appearance.test.mjs)
- [tests/office-face.test.mjs](../../tests/office-face.test.mjs)
- [tests/office-portrait.test.mjs](../../tests/office-portrait.test.mjs)
- [tests/office-patrol.test.mjs](../../tests/office-patrol.test.mjs)

## 逐项记录

### A22 楼层导览与布局兼容 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 全层与七个近景入口可选，退出近景或进入布置后投影坐标复位。[layout.test.mjs](../../tests/layout.test.mjs) 旧家具与工位保留。[正式办公室记录](../../docs/acceptance/showroom.md)覆盖 WebGL 2 实机与无 WebGL 2 测试。[四向扩建实测](../../docs/acceptance/office-floor.md)核对旧公司与区域取景。[外观与动作](../../docs/acceptance/office-appearance.md)、[精细捏脸](../../docs/acceptance/office-face.md)、[照片捏脸](../../docs/acceptance/office-photo.md)、[多角度轮廓](../../docs/acceptance/office-angles.md)、[照片写实](../../docs/acceptance/office-portrait.md)、[体型与表情](../../docs/acceptance/office-performance.md)、[员工声音](../../docs/acceptance/office-speech.md)、[本机克隆与随声动作](../../docs/acceptance/office-voiceprint.md)。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)。 [巡视、交稿对比与面对面交流](../../docs/acceptance/office-patrol.md)、[巡视角色与视角切换](../../docs/acceptance/office-patrol.md#巡视角色与视角切换)。
- 验证边界。其他显卡与触屏真机
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A23 员工活动与中断 · 本机通过

- [x] 核对本机行为。[rooms.test.mjs](../../tests/rooms.test.mjs) 核对茶歇到齐计时和派工中断，汇报只统计本人实际工作。[office-production.test.mjs](../../tests/office-production.test.mjs) 核对成品无茶歇台词。[showroom.test.mjs](../../tests/showroom.test.mjs)核对步态、落座、打字、真实派工和会议中断。[office-floor.test.mjs](../../tests/office-floor.test.mjs)核对转向后的座位和茶歇。[入座与茶歇](../../docs/acceptance/office-interior.md)。[外观与动作](../../docs/acceptance/office-appearance.md)、[精细捏脸](../../docs/acceptance/office-face.md)、[照片捏脸](../../docs/acceptance/office-photo.md)、[多角度轮廓](../../docs/acceptance/office-angles.md)、[照片写实](../../docs/acceptance/office-portrait.md)、[体型与表情](../../docs/acceptance/office-performance.md)、[员工声音](../../docs/acceptance/office-speech.md)、[本机克隆与随声动作](../../docs/acceptance/office-voiceprint.md)。 [麦克风对话与插话](../../docs/acceptance/office-intercom.md)。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A24 宠物与空间边界 · 本机通过

- [x] 核对本机行为。[rooms.test.mjs](../../tests/rooms.test.mjs) 猫狗可散步、返回垫子、回应点击和员工。人数不足或第二座被挡时无人出发。[office-floor.test.mjs](../../tests/office-floor.test.mjs)核对搬迁后的宠物垫。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
