<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M10 自由建造 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/showroom.test.mjs](../../tests/showroom.test.mjs)
- [tests/office-floor.test.mjs](../../tests/office-floor.test.mjs)
- [tests/layout.test.mjs](../../tests/layout.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

## 逐项记录

### A25 扩建与部门规划 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 扩建、绘制、改名为“编辑一室”、调尺寸、套用示范和按工位招聘。[layout.test.mjs](../../tests/layout.test.mjs) 删除房间保留家具。[实机记录](../../docs/acceptance/showroom.md)覆盖南区 D5、D6 及自动补位 D7。[四向扩建](../../docs/acceptance/office-floor.md)验证独立扩建、收回与四角工位。
- 验证边界。真机拖绘手感
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A26 隔断与通行 · 本机通过

- [x] 核对本机行为。[layout.test.mjs](../../tests/layout.test.mjs) 实墙挡人和宠物，门洞恢复通行。新增未扩建楼层挡门测试，候选布局被拒，旧档仍可载入修正。[showroom.test.mjs](../../tests/showroom.test.mjs)验证南区员工经门洞返岗。[office-floor.test.mjs](../../tests/office-floor.test.mjs)覆盖会议室门口与活动点阻塞。[室内通行](../../docs/acceptance/office-interior.md)。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A27 家具、预览与存档 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 两种视图混合撤销、重做。[layout.test.mjs](../../tests/layout.test.mjs) 在同一存档往返验证房间、独立隔断、旋转工位和 D5 员工。[showroom.test.mjs](../../tests/showroom.test.mjs)核对四个朝向、跨视图整组撤销重做与七人存档往返。[搬迁实测](../../docs/acceptance/office-floor.md)核对 11 组设施、九人存档和旧档恢复。[内部家具与撤销](../../docs/acceptance/office-interior.md)。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
