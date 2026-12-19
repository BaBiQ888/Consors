# M11 主管托管 · 技术设计

## 职责与边界

CEO 选择主管和本次可调度人员，由主管安排分工并汇报。跨部门人选须单独勾选。模型最多参与一次分工，附件摘录和团队汇总均在本机完成。

## 入口与依赖

[SupervisorPanel.tsx](../../frontend/modules/employees/views/SupervisorPanel.tsx) 的 `useScope` 管理人选与模型，`SupervisorInbox` 定位原任务。M8 决定主管与员工可用工具，M5 控制预算和后台执行，M7 负责交付，M9 驱动当面汇报。

## 数据与接口

`Work.delegation` 保存主管和候选快照，`Work.plan` 记录实际分工。[supervision.ts](../../shared/domain/employees/supervision.ts) 的 `confirmDelegation` 对照当前公司复查身份、关系、分数和空闲状态。`supervisorReport` 从回执生成缺项或验收摘要。

## 关键流程与设计取舍

更改目标或候选人须重新授权。执行时先预留全部候选，本地按岗位、经历、直属关系和负荷排序。模型路径用 `plannerInput` 生成编号、关系与分数，另发目标、主管岗位和提示词。[runDelegation.ts](../../shared/application/runDelegation.ts) 核对返回分工后转入本地团队任务。验收只给实际参与人计经验。

## 异常与验证

越界编号、重复任务、遗漏目标或选择 CEO 明确排除的任务均须拦截。[supervision.test.mjs](../../tests/supervision.test.mjs) 验证候选变更、隐私边界及取消后迟到回执。[interface.test.mjs](../../tests/interface.test.mjs) 在受控模型下验证关页收稿，并检查汇报与补资料。

## 0.75.0 规划、分项和汇总

主管模型规划单独占一轮。按候选范围验证规划成功后才分派。每名员工沿用本人的会话，整单只预留一次模型预算。

[实现](../../shared/application/runDelegation.ts) · [设计](../../docs/architecture/mission-turns.md) · [mission-turns.test.mjs](../../tests/mission-turns.test.mjs) · [服务端执行](../../backend/src/modules/workforce/application/duty.ts)
