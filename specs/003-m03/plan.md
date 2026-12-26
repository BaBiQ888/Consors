# M3 团队协作 · 技术设计

## 职责与边界

用选题会组织秘书、主管、编辑和设计师完成一单正文与封面。四人分工固定，参与人可替换。编辑和设计师须分属不同部门，项目协作不改变汇报关系。

## 入口与依赖

[ProjectForms.tsx](../../frontend/modules/projects/views/ProjectForms.tsx) 收集目标、成员与授权。[Meeting.tsx](../../frontend/modules/collaboration/views/Meeting.tsx) 展示群聊、方案和交接记录。秘书复用 M2 的 Pi 摘编，交付后进入 M4 审阅。M5 可保留后台执行进度。

## 数据与接口

[project.ts](../../shared/domain/collaboration/project.ts) 的 `Project` 保存成员快照、摘录、发言、轮次和决议。编辑任务以项目为输入，设计任务引用编辑任务编号。[team.ts](../../frontend/modules/collaboration/application/team.ts) 的 `prepare` 在摘录前和立项前各核对一次成员，`minutes` 根据项目记录生成纪要。

## 关键流程与设计取舍

`startMeeting` 建立空讨论，初始 `round` 为 0。留言只记 CEO 原话。点名授权后按发言人调用模型，`recordReply` 核对待回问题，只把匹配的成功回执写成员工发言。切换公司、等待和重载均不代答或重发。`dispatch` 仅在未决策且无待回发言时建立一对任务。正文提交后，设计师按正文标题排版。

## 麦克风输入与打断

项目选题会群聊复用 [VoiceBar](../../frontend/modules/office/views/VoiceBar.tsx)。转写完成后，仅在当前已选择模型、无待回票据且处于可点名阶段时沿用 ask，其余调用 interjectProject 只记录 CEO 原话。已有点名的归属、计次和回执条件不变。暂停及结束状态沿用原会议约束。见[语音验收](../../docs/acceptance/office-intercom.md)。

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

## A06–A07 目标项目与首发文章模板

支持自主执行的服务通过[项目表单](../../frontend/modules/projects/views/ProjectForms.tsx)默认选择按目标协作。[目标项目](../../frontend/modules/projects/views/GoalProject.tsx)记录目标、资料、一位负责人以及可选截止日期与验收条件。立项不会预定成员或触发模型。核对时从可用员工中逐人选择可协作对象，工具和附带资料独立确认，交付形式、分工、工具选择及是否求助由员工依据进度决定。旧四人选题流程只在首发文章模板中运行，离线页明确标示可用模板。群聊默认保存用户留言，单次发言和自主执行保留各自的授权。

- 每家公司可选保存 `goalProjects`，最多 64 条。每项有独立的 `goal-` 来源编号、标题（48 字）、目标（1,100 字）、可选原文（12,000 字以内）、负责人、建立时间和已保存工作单编号。目标与资料会随存档导出，立项前提示范围。导入复核编号唯一性、字段、人员归属及文件与已归档任务的关联，不恢复权限或他公司的工作。
- [项目面板](../../frontend/app/views/MeetingPage.tsx)按需打开一个项目的工作状态。复用团队来源及[原入口验收](../../frontend/modules/employees/views/EntryWork.tsx)，将公司、来源、标题、目标、负责人和资料绑定至版本。项目列表和保存文件按六条递增，不预取所有工作单。选择归档后文件中心持有正文，项目只追加编号，文件引用不改变来源版本。
- 桌面目标项目侧栏随窗口拓宽，为主导航留出空间。目标、材料和进度正文跟随侧栏纵向滚动。有交付版本的结果支持预览和原文切换。已采用的交稿从「打开文件」进入文件中心同款对话框，关闭后保留项目位置。
- 执行使用公司预算、可选项目额度和员工长期会话。撤权、超额、结果不明与重载沿用原工作单处置。旧存档没有目标项目字段时仍可读取。回退旧页面前先核对并导出进行中的工作和需要保留的文件，旧页面只展示原模板项目及已归档任务。
- [项目数据用例](../../tests/project.test.mjs)和[页面用例](../../tests/entry-chat.test.mjs)覆盖无自动派工、受限材料、授权验收、回溯、默认留言与旧模板。
- [设置与交接](../../frontend/modules/projects/views/GoalManagement.tsx)在展开和确认时分别读取项目待办，核对接单回执、当前项目版本、人员范围与已存文件。负责人或交付要求变化递增版本，保留文件作者。归档只改变可派工状态，恢复不会重发。见[验证与回退](../../docs/acceptance/goal-projects.md)。
