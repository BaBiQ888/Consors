# M107 项目、会议与经营调度

## 职责与边界

用户描述项目目标、议题或周期。助手根据当前事实选择立项、开会、安排工作、追踪和返工。项目、会议与即时工作共用来源和交付版本。未来周期只在独立授权内执行。

## 入口与依赖

[业务命令](../../frontend/modules/employees/application/companyOperations.ts)复用[目标项目](../../shared/domain/collaboration/project.ts)与[会议](../../shared/domain/collaboration/meetings.ts)规则。[工单适配](../../frontend/modules/employees/application/companyOrders.ts)通过[共享契约](../../shared/contracts/agent-runtime.ts)接入[原服务](../../backend/src/modules/employees/application/commands.ts)。依赖 M16、M81、M84、M106。

## 数据与接口

project_manage 操作负责人、交付期限、验收标准和归档状态。meeting_manage 操作参会人、议题和结论。work_assign 可带来源、参与人、本单材料与逐人授权。work_list 按当前公司读取工单摘要。work_follow 按原编号停止、验收、退回或补充后续工作。work_intervene 处理补证、单次工具许可和未知结果核对。核准只针对本人看见的当前版本。未知结果只允许核账结束。

schedule_manage 通过[周期契约](../../shared/domain/employees/operations.ts)与[调度器](../../backend/src/modules/workforce/application/recurring.ts)管理一名员工的定时工作。每天、周一至周五、每周指定一天，按服务端当地时间执行 1–7 次。有效期分别为一周、两周、次数乘一周。未带周期的旧计划沿用每天和原指纹。新计划不携带即时扩展、私人记忆或沙箱授权。

## 关键流程与设计取舍

总经理的即时派工预览列出负责人和全部协作者，允许只提目标。显式指定后，负责人缺失或不符均不能提交。工单和参与者用原有公司与员工编号，收到匹配的接单回执才显示进度入口。[受控验收](../../docs/acceptance/office-manager.md)

A189 派工由当前项目或议题生成来源版本，变更及归档前核对未完结工作。负责人、材料和成员权限在确认时复核。返工绑定待验收版本，保留原单和新单关系。验收要求本人看过完整交付。项目和会议不会因创建就触发付费工作。周期任务使用单独来源，不自动继承会议记录。

## 异常与验证

A190 [对话联调](../../tests/company-operations.test.mjs)覆盖跨来源隔离、项目派工、返工验收、创建及撤销周期。[调度回归](../../tests/entry-schedule.test.mjs)验证周期、执行前权限、取消和过期。回退前撤销每周及工作日计划，核对已接单的任务，避免旧版按每天解释。详见[验收记录](../../docs/acceptance/M101-M110.md)。

## 项目组派工

[房间项目入口](../../frontend/modules/office/views/RoomProject.tsx)在同一次存档事务内创建并关联目标项目，也可关联负责人在组内的未归档项目。一个项目同时最多关联一个房间。[项目页](../../frontend/modules/projects/views/GoalProject.tsx)取本组在岗员工与可接单人员的交集。[授权表单](../../frontend/modules/employees/views/EntryConsent.tsx)为新的即时派工预选组内同事，用户可调整。入组、立项和群聊均不授予执行权限，不分配固定角色。历史工作单、周期授权、验收与文件仍使用原项目身份。

### 本机团队单验收

公司工单清单在没有项目筛选时可同时列出本公司团队已交稿的任务。仅匹配已有团队记录、负责人、交付编号以及当前稿件。任务编号沿用办公材料的命名空间，与后台工单编号分开。筛选员工按本单负责人。查询只返回摘要，原稿只交给本人核对。已验收稿不能再次验收，停止和返工不走这条路径。

确认前只改临时草稿，使用原有验收规则更新交付状态和文件版本。公司助手提交时复核原始任务版本和整份管理状态，失效则放弃。工作单与正文的持久化格式保持不变。
