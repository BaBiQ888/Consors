# M10 自由建造 · 技术设计

## 职责与边界

允许按需扩建南区、套用示范分区、规划部门房间和调整家具。未启用扩建的公司保留原有尺寸和座位。房间只提供招聘时的部门建议，删除房间保留家具与人员。

## 入口与依赖

[Builder.tsx](../../frontend/modules/office/views/Builder.tsx) 接收绘制与修改操作，[Blueprint.tsx](../../frontend/modules/office/views/Blueprint.tsx) 将平面图指针换算为场景坐标。M1 的公司存档持久化布局，M9 的员工与宠物共用通道几何。

## 数据与接口

[三维布置](../../frontend/app/views/LayoutPage.tsx)提供南区空地入口。[平面建造](../../frontend/modules/office/views/Builder.tsx)在尚未扩建时允许一次应用两间工作室。沿用现有布局校验与撤销栈，整个方案一次提交。工位、绿植、落地灯、软墩、沙发和书柜按物件编号、位置和旋转创建实例。拖动只预览，提交后使用更新后的布局计算路线。招聘复用现有空位或自动补位逻辑，不向存档写入模型、动画或镜头。见[跨视图与七人场景测试](../../tests/showroom.test.mjs)。

[layout.ts](../../shared/domain/office/layout.ts) 用 `Layout` 保存扩建状态、房间与隔断。`Snapshot` 同时包含家具和布局，`footprint`、`seatPoint` 根据朝向计算占地与座位。`updatePart` 返回候选快照，原布局保留至校验通过。

## 关键流程与设计取舍

`segments` 将带门墙拆成两段，`route` 在可行走格上搜索路径。`designError` 检查占地、房间及通行，阻断会议室时提示原因。未扩建楼层的编辑同样检查入口，旧存档可先载入再移开家具。[useLayout.ts](../../frontend/app/hooks/useLayout.ts) 为平面图和三维场景共用最近 24 步布局历史，刷新后只恢复已保存的布局。

## 异常与验证

重复编号、孤立部门、重叠隔断和无效门洞应被拒绝。[layout.test.mjs](../../tests/layout.test.mjs) 覆盖墙体、门洞、旋转和导入，[interface.test.mjs](../../tests/interface.test.mjs) 验证绘制、撤销重做与按工位招聘。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
