# M1 可操作办公室 · 技术设计

## 职责与边界

维护公司、组织关系、工位和工作记录。新工作区预置小满工作室，另建公司时可选择四人团队或空白公司。走动和宠物反馈只改变场景表现，不产生模型费用。

## 入口与依赖

[useShell.ts](../../frontend/app/hooks/useShell.ts) 将招聘、换座、任务面板和 [office.ts](../../frontend/modules/office/application/office.ts) 的场景点选接到同一家公司。M9 处理空闲活动，M10 校验家具位置，M2 的实际交付走独立队列。

## 数据与接口

[办公室](../../frontend/modules/office/application/office.ts)进入时按 WebGL 2 能力选择画面。切换布置、扩建或招聘时沿用当前画布和公司数据。三维视角默认聚焦主办公区，东侧设施可从全层总览查看。家具和公共设施共用拖动与键盘操作，公共设施用稳定标识区分于可招聘的工位。无 WebGL 2 的布局编辑与存档兼容见[回归用例](../../tests/showroom.test.mjs)。

[model.ts](../../shared/domain/office/model.ts) 用 `Save.active` 选择公司。`makeCompany` 分配独立标识，`Staff.seat` 引用工位，`Task.owner` 引用员工。`canManage` 向上检查汇报链。浏览器通过 [storage.ts](../../frontend/modules/platform/application/storage.ts) 的 `WorkspaceStore.persist` 保存整个工作区。

实现分层见[OfficeShell.tsx](../../frontend/app/OfficeShell.tsx)、[identity.ts](../../shared/domain/office/identity.ts)、[tasks.ts](../../shared/domain/office/tasks.ts)。

## 关键流程与设计取舍

`addTask` 检查员工占用。实际工作由交付队列写入 `work`，项目面板与工位共享状态。旧存档中缺少 `work` 的任务只读，不占用员工，不参与计时、暂停、返工、验收或发言。保留旧存档字段和兼容入口，`advance` 不再生成进度或回执。

## 异常与验证

存档损坏或其他页面已改写时停止覆盖。[model.test.mjs](../../tests/model.test.mjs) 覆盖循环汇报、座位冲突与恢复，[interface.test.mjs](../../tests/interface.test.mjs) 验证拖动、刷新、宠物点击和走动中派工。真实设备的光影与触控仍需体验。

[内部家具草稿](../../frontend/modules/office/views/InteriorEditor.tsx)通过现有布局入口一次写入公司存档，Esc 丢弃草稿。存档无内部覆盖时使用默认布置。见[兼容与撤销测试](../../tests/office-interior.test.mjs)。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
