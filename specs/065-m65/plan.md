# M65 版本审批 · 技术设计

## 职责与边界

逐项核对 M64 交回的正文、引用和版本差异。负责人决定批准、退回或另存修订，当前版本和实际依赖都获批后才能交给 M66。自动检查引用位置，事实是否成立由人判断。

## 入口与依赖

[ApprovalPanel.tsx](../../frontend/modules/projects/views/ApprovalPanel.tsx) 展示带行号的资料与历史稿，使用 [compareLines](../../shared/domain/projects/diff.ts) 对比两版正文。项目状态和事件由 [deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) 统一保存，M67 据此回放。

## 数据与接口

`StepState` 保留版本列表、阶段和意见。`Version.inputs` 按任务编号记录当时采用的前置版本。[approval.ts](../../frontend/modules/projects/application/approval.ts) 的 `target65` 要求指定当前版本、允许的阶段和明确确认，项目仍在执行时拒绝变更。

## 关键流程与设计取舍

`approveStep` 先用 `approvalBlockers` 递归核对实际输入，再用 `approvalEvidence` 排除空行和越界引用。`returnStep` 保存返工意见，`reviseStep` 新增人工版本。两者均使相关下游旧成果失效，独立支线保留。变更先写私有草稿，验证成功后再替换项目。

## 异常与验证

[m65.test.mjs](../../tests/m65.test.mjs) 覆盖跨版本确认、上游撤回、跨公司切换，以及事件空间不足时整次操作回滚。审核旧稿不会继承对新稿的批准。
