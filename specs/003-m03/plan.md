# M3 团队协作 · 技术设计

## 职责与边界

用选题会组织秘书、主管、编辑和设计师完成一单正文与封面。四人分工固定，参与人可替换。编辑和设计师须分属不同部门，项目协作不改变汇报关系。

## 入口与依赖

[ProjectForms.tsx](../../frontend/modules/projects/views/ProjectForms.tsx) 收集目标、成员与授权。[Meeting.tsx](../../frontend/modules/collaboration/views/Meeting.tsx) 展示群聊、方案和交接记录。秘书复用 M2 的 Pi 摘编，交付后进入 M4 审阅。M5 可保留后台执行进度。

## 数据与接口

[project.ts](../../shared/domain/collaboration/project.ts) 的 `Project` 保存成员快照、摘录、发言、轮次和决议。编辑任务以项目为输入，设计任务引用编辑任务编号。[team.ts](../../frontend/modules/collaboration/application/team.ts) 的 `prepare` 在摘录前和立项前各核对一次成员，`minutes` 根据项目记录生成纪要。

## 关键流程与设计取舍

`startMeeting` 建立空讨论，初始 `round` 为 0。留言只记 CEO 原话。点名授权后按发言人调用模型，`recordReply` 核对待回问题，只把匹配的成功回执写成员工发言。切换公司、等待和重载均不代答或重发。`dispatch` 仅在未决策且无待回发言时建立一对任务。正文提交后，设计师按正文标题排版。

## 异常与验证

占用、重复角色或未授权材料会阻止立项。故事方案需要案例，取消真实案例要求须明确确认。[project.test.mjs](../../tests/project.test.mjs) 覆盖重复决策、恢复封面和取消释放成员，[interface.test.mjs](../../tests/interface.test.mjs) 覆盖会议室入座与决策后下载。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.74.0 执行与资源约束

项目讨论按实际发言人登记。秘书、编辑、设计师各用自己的会话，正文交接持久化后才运行封面，重试不重写正文。

[实现](../../shared/domain/collaboration/project.ts) · [设计与恢复](../../docs/architecture/duty-concurrency.md) · [duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)

## 0.75.0 公司切换与会议发言

0.100.2 起，切回公司只显示已有记录，旧脚本发言回执可继续按原编号核对。新讨论没有定时发言。

[实现](../../frontend/app/hooks/useCompanies.ts) · [设计](../../docs/architecture/local-sessions.md) · [local-sessions.test.mjs](../../tests/local-sessions.test.mjs)

## 与 M76 工作状态的关系

群聊转派使用项目编号，点名变化清除资料选择。旧发言回执不推测会议渠道。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/collaboration/views/Meeting.tsx)与[复验用例](../../tests/work-transfer.test.mjs)。
