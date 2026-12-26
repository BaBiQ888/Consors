# M63 项目排期 · 技术设计

## 职责与边界

将目标、原文、人员和依赖整理成可保存的项目计划。试算用于比较不同并发人数下的工期，不会发任务、调用模型或取得 M64 执行授权。

## 入口与依赖

[SchedulingPanel.tsx](../../frontend/modules/projects/views/SchedulingPanel.tsx) 支持空白新建、示例和 M58 材料转入。[scheduling.ts](../../frontend/modules/projects/application/scheduling.ts) 的 `staffScheduleStatus` 综合 M17 停用名单、项目占用、值班任务与员工摘录权限，`nextScheduleStep` 优先推荐空闲且负荷低的人。

## 数据与接口

[deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) 声明 `Plan`、`Step` 和 `DeliveryProject`。每家公司通过 `portfolio` 保存项目和当前编号。`savePlan` 复查人员、依赖与修订号，写入项目和建立或调整事件。每项目最多十项任务。

## 关键流程与设计取舍

`graph63` 按深度优先路径报告具体循环。`scheduleSteps` 在任务结束时依编辑顺序安排就绪项，限制并发一至三人，同一员工不能重叠。倒推余量时临时计入资源等待，原始依赖只描述资料传递。已启动项目须经 `draftSchedulePlan` 复制，剥离版本和审批记录。

## 异常与验证

缺失前置、人员停用或旧版本覆盖均拒绝保存。[m63.test.mjs](../../tests/m63.test.mjs) 验证循环路径、存档恢复、独立复制和读书会样例，三人、两人和单人预计分别耗时 30、35 和 55 分钟。

公司助手把试算与保存分开声明。试算使用已有排期编号或按用户分工拟定的步骤，可设并发数，不需要提交项目原文或截止日期。保存时仍须完整核对目标、材料、人员和依赖。验收按各人实际工时、并行峰值和最终工期交叉检查。
