# M1 可操作办公室 · 技术设计

## 职责与边界

维护公司、组织关系、工位和演示任务。新工作区预置小满工作室，另建公司时可选择四人团队或空白公司。走动和宠物反馈只改变场景表现，不产生模型费用。

## 入口与依赖

[useShell.ts](../../frontend/app/hooks/useShell.ts) 将招聘、换座、任务面板和 [office.ts](../../frontend/modules/office/application/office.ts) 的场景点选接到同一家公司。M9 处理空闲活动，M10 校验家具位置，M2 的实际交付走独立队列。

## 数据与接口

[model.ts](../../shared/domain/office/model.ts) 用 `Save.active` 选择公司。`makeCompany` 分配独立标识，`Staff.seat` 引用工位，`Task.owner` 引用员工。`canManage` 向上检查汇报链。浏览器通过 [storage.ts](../../frontend/modules/platform/application/storage.ts) 的 `WorkspaceStore.persist` 保存整个工作区。

实现分层见[OfficeShell.tsx](../../frontend/app/OfficeShell.tsx)、[identity.ts](../../shared/domain/office/identity.ts)、[tasks.ts](../../shared/domain/office/tasks.ts)。

## 关键流程与设计取舍

`addTask` 检查员工占用后创建任务。演示进度由已用时长和本轮开始时间计算，`advance` 只推进没有工作回执的任务。暂停时冻结进度，返工增加轮次。项目面板和工位共享状态，动画无需参与计时。

## 异常与验证

存档损坏或其他页面已改写时停止覆盖。[model.test.mjs](../../tests/model.test.mjs) 覆盖循环汇报、座位冲突与恢复，[interface.test.mjs](../../tests/interface.test.mjs) 验证拖动、刷新、宠物点击和走动中派工。真实设备的光影与触控仍需体验。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
