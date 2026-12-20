# M9 办公室与员工日常 · 技术设计

## 职责与边界

提供全层及七个区域的近景导览，协调茶歇、汇报、访宠和散步。生活事件不调用模型，工作和会议可随时打断活动。临时动作无需写入公司存档。

## 入口与依赖

[FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) 选择区域，[office.ts](../../frontend/modules/office/application/office.ts) 的 `positionCamera` 计算取景。布置和切换公司时回到全层。M1 提供工位与员工，M3 标记会议占用，M10 提供隔断与路线，M11 可指定主管到场汇报。

## 数据与接口

[rooms.ts](../../shared/domain/office/rooms.ts) 分别定义取景范围、固定障碍及活动站位。[life.ts](../../frontend/modules/office/application/life.ts) 用 `Trip` 记录本次参与者和结束时间。员工持有路径，宠物通过 `companion` 各自维护散步、返回垫子和互动状态。

## 关键流程与设计取舍

`startVisit` 先找齐空闲人选并算出全部路径，再一起出发。`finished` 等最后一人到达才开始计时，任一人接单即结束整次茶歇。茶歇只改变场景活动，不生成对白。`speech` 只统计汇报者本人负责且包含 `work` 的任务。移动按实际步长经过拐角，减少低帧率下的跳动。

## 异常与验证

人数不足或第二个站位被挡时保留原活动。[rooms.test.mjs](../../tests/rooms.test.mjs) 检查往返路线、等待、中断和宠物回应。[interface.test.mjs](../../tests/interface.test.mjs) 验证相机投影和布置复位，显卡渲染效果仍需实机核对。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
