# M7 目标派工与员工成长 · 技术设计

## 职责与边界

把一份资料和工作目标拆成要点、行动、风险或标题任务。CEO 可删改分工和换人，确认后由负责人组织本地交付。个人经验仅沿用指定方法，不能带入旧稿事实。

## 入口与依赖

[Mission.tsx](../../frontend/modules/employees/views/Mission.tsx) 的 `MissionForm` 预览人选与资料。M2 的 `WorkQueue` 在提交时复查成员及占用。M5 可承接后台任务，M8 的分工建议和 M11 的主管托管都复用这里的交付类型。

## 数据与接口

[people.ts](../../shared/domain/office/people.ts) 定义 `AssignmentPlan`、`Member` 和 `PartResult`。分工与分项回执随任务保存，`Staff.memory` 记录经验来源和方法。`career` 从已验收记录按人、按单统计，兼任时再分别累计技能。

## 关键流程与设计取舍

[plan.ts](../../shared/domain/employees/plan.ts) 的 `infer` 识别目标，`recommend` 先分配专长匹配的任务，并对重复选人扣分。调整方案或资料需重新授权。[runMission.ts](../../shared/domain/employees/runMission.ts) 由负责人摘录，成员各读其分项，负责人汇总署名和行号。缺项时保留原任务求助。

## 异常与验证

不足两名空闲员工时无法成组，过期回执不能覆盖新轮次。[mission.test.mjs](../../tests/mission.test.mjs) 验证多人交接、缺项补交、经验替换撤销和长资料边界。[interface.test.mjs](../../tests/interface.test.mjs) 验证调整分工后重新授权。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

## 0.75.0 按实际执行人排队

负责人提取完成后释放会话，等待成员时可以先处理私聊。分项齐备后负责人回到同一会话汇总。一人兼任多项按轮次串行，停止时撤销剩余分项。

[实现](../../backend/src/modules/workforce/application/dispatch.ts) · [设计](../../docs/architecture/mission-turns.md) · [mission-turns.test.mjs](../../tests/mission-turns.test.mjs) · [服务端执行](../../backend/src/modules/workforce/application/duty.ts)

## 0.79.0 短任务运行时

[短任务](../../shared/domain/employees/pi.ts)通过[驱动契约](../../shared/contracts/runtime/step-driver.ts)委托[Pi 适配器](../../shared/adapters/pi.ts)转换事件，平台控制调用顺序、授权、输入和结果。模型请求发出和返回时均核对资料授权。保留每次最多一次模型调用的兼容行为。见[替换和补丁记录](../../docs/architecture/pi-boundary.md)与[契约测试](../../tests/pi-boundary.test.mjs)。
