# M70 员工通信 · 技术设计

## 职责与边界

让员工从本单团队中查找具备相关能力的同事，发起复核、委派或讨论。收件人使用自己的会话和授权处理本单原文及请求正文，无法读取发件人的其他工作记录。复核回复不代替 M65 的版本审批。

## 入口与依赖

[M70 通信实现](../../backend/src/modules/employees/application/messages.ts) 通过 `messageTools` 向 M71 提供同事查询和三类通信工具。M68 的 [dispatch](../../backend/src/modules/employees/application/scheduler.ts) 在私有副本里调用 `sendMessage`，由 M72 一起保存发件任务和接收任务。

## 数据与接口

`list_employees` 返回编号、姓名、岗位、能力及可联系状态。消息含收件人 `to` 和正文 `text`。公司、发件任务及调用编号共同确定子任务编号，子任务保留根单、上级、团队、模式和共同轮次上限。

实现分层见[board.ts](../../backend/src/modules/employees/adapters/board.ts)。

## 关键流程与设计取舍

检查参与资格和祖先链，禁止向自己或等待回复的上级派单，最多转交四次。发件人进入等待状态，接收人入队。`deliverReply` 核对双方事件、最近请求和任务范围，只有匹配的首次回复能唤醒发件任务。[workTimeline](../../frontend/modules/employees/hooks/harnessClient.ts) 根据上级任务和调用编号将子单记录放在对应回复之前，确保同一毫秒内仍先收件后答复。

## 异常与验证

重复消息不再派单，同号改写请求会被拒绝。[m70.test.mjs](../../tests/m70.test.mjs) 验证双单逆序回信、过期回复、循环委派和撤权。三人逐级讨论在受控模型下复用三个会话。

## 跨层回归

- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)

## 0.74.0 执行与资源约束

讨论、复核和委派使用接收人的员工会话。发起人等待期间可处理其他工作。回执按原工作单和调用编号归还。

[实现](../../backend/src/modules/employees/application/scheduler.ts) · [设计与恢复](../../docs/architecture/unified-sessions.md) · [unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)

## 0.77.0 多人并行复核

[通信服务](../../backend/src/modules/employees/application/messages.ts)提供一次向 2 至 4 位同事提问的工具，整组校验后再投递。按调用和收件员工关联回信，收齐后只恢复一次。见[协议](../../docs/architecture/parallel-messages.md)和[消息用例](../../tests/parallel-messages.test.mjs)。详见 [M73 技术设计](../073-m73/plan.md)。

## 0.78.0 员工自主协商与动态任务拆解

[分工工具](../../backend/src/modules/employees/application/plan-work.ts)按版本受理同一根单的分项。通信层沿用按人校验的投递和回复机制，增加分项名与版本核对，跨版仅投递新要求。见[协议](../../docs/architecture/negotiation-protocol.md)和[通信测试](../../tests/negotiation-protocol.test.mjs)。详见 [M74 技术设计](../074-m74/plan.md)。

## 真实模型复核

[本机对照](../../docs/acceptance/local-follow-up.md)只改候选岗位和技能归属。模型通过实际回环接口、授权目录、员工会话和调度选择同事。检查有效派单前的名册查询、收件人、回复次数、结果与会话身份。端口未配置时不启动该项。

在公司助手查到原工单后，同一轮的目录仍提供同事协作进度。按根单核对消息类型和各分支历史长度，不传同事原文。单人交付的进度只能验证根单。
