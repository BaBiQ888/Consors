# M46 技能进化 · 技术设计

## 职责与边界

把已验收材料和本次反馈转化为三类可选规则，分别处理行动分工、风险和原文行号索引。规则只影响主动选用它的新计划，不训练模型，也不赋予员工额外工具权限。

## 入口与依赖

[LearningPanel.tsx](../../frontend/modules/knowledge/views/LearningPanel.tsx) 用于选择依据、比较预演和确认版本。读取 M26 复盘、已验收任务和项目批注。M43 按负责人及选择项生成计划，M47 记录规则操作的状态。

## 数据与接口

[learning.ts](../../shared/domain/knowledge/learning.ts) 的 `evidence` 生成带来源和摘句的 `Evidence`。`preview` 返回一次性 `Preview`，`activate` 复核并保存到公司 `M46Data`。每个 `Track` 对应全公司或一位员工，记录启用版本、变更序号和来源引用。`activeRules` 合并两个范围并返回 `RuleRef`。

## 关键流程与设计取舍

预演用 `evaluate` 在两份固定样例上比较六个检查项，分数仅代表样例覆盖。确认时重新比对所选依据与版本。`switchVersion` 切换或停用时推进序号，回滚到同一版也会令旧计划失效。先停用再由 `forget` 删除记录。

## 异常与验证

拒绝已失效的来源、越权负责人和重复发布。[m46.test.mjs](../../tests/m46.test.mjs) 检查个人与公司范围、规则预演、历史恢复、逐项采用和回滚后的重新授权。
