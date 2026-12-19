# 按功能查找源码

先看[架构与模块入口](../architecture.md)，再按[代码依赖表](modules.md)定位调用方和实现。前端见 [frontend](../../frontend/README.md)，后端见 [backend](../../backend/README.md)，共享规则见 [shared](../../shared/README.md)。

这份导览列出常用入口。追踪某一项需求时，先从[模块设计](../../specs/README.md)找到相应的 plan.md 和测试。

## 应用入口与运行服务

| 位置 | 用途 |
| --- | --- |
| [frontend/app/main.tsx](../../frontend/app/main.tsx) 和 [frontend/styles/style.css](../../frontend/styles/style.css) | 管理界面、表单、操作和响应式布局 |
| [frontend/app/Operations.tsx](../../frontend/app/Operations.tsx) 和 [frontend/modules/platform/application/workspace.ts](../../frontend/modules/platform/application/workspace.ts) | 经营工作台、跨模块传递与按员工记账的模型请求 |
| [frontend/modules/platform/application/duty.ts](../../frontend/modules/platform/application/duty.ts) 与 [frontend/modules/platform/views/Briefing.tsx](../../frontend/modules/platform/views/Briefing.tsx) | 本机服务连接、回执确认、秘书简报和用量筛选 |
| [backend/src/modules/workforce/application/duty.ts](../../backend/src/modules/workforce/application/duty.ts) 与 [backend/src/start.ts](../../backend/src/start.ts) | 单机 SQLite 队列、预算预留、重启恢复和本机监听 |
| [backend/src/http/gateway.ts](../../backend/src/http/gateway.ts) | 可选的同源模型接口，不在页面保存服务密钥 |
| [backend/src/modules/workforce/application/schedule.ts](../../backend/src/modules/workforce/application/schedule.ts) 和 [backend/src/modules/tools/registry.ts](../../backend/src/modules/tools/registry.ts) | 周期执行、外部工具白名单和一次性确认 |
| [scripts/build.mjs](../../scripts/build.mjs) | 本地离线版打包与依赖许可 |
| [tests](../../tests) | 模型单测、打包后界面及场景交互测试 |

## 员工与任务执行

统一会话、模型决策和工作状态的跨层路径分别见[员工会话](unified-sessions.md)、[决策循环](work-loop.md)和[状态面板](work-status-desk.md)。

| 位置 | 用途 |
| --- | --- |
| [shared/domain/office/people.ts](../../shared/domain/office/people.ts) 与 [frontend/modules/employees/views/Career.tsx](../../frontend/modules/employees/views/Career.tsx) | 员工风格、职级、验收经历、个人经验与撤销 |
| [frontend/modules/employees/views/AgentSettings.tsx](../../frontend/modules/employees/views/AgentSettings.tsx) 与 [shared/domain/employees/agent.ts](../../shared/domain/employees/agent.ts) | 员工模型选择、岗位提示词、工具权限和历史回执校验 |
| [shared/domain/employees/decide.ts](../../shared/domain/employees/decide.ts) | 自主处理的工具定义、规则选择、参数校验与执行 |
| [shared/domain/employees/supervision.ts](../../shared/domain/employees/supervision.ts) 与 [shared/application/runDelegation.ts](../../shared/application/runDelegation.ts) | 主管候选、权限范围、按专长分工、模型分配校验和本机交接 |
| [frontend/modules/employees/views/SupervisorPanel.tsx](../../frontend/modules/employees/views/SupervisorPanel.tsx) 和 [frontend/styles/supervision.css](../../frontend/styles/supervision.css) | 托管授权、首页汇报和任务详情 |
| [shared/domain/employees/plan.ts](../../shared/domain/employees/plan.ts)、[frontend/modules/employees/views/Mission.tsx](../../frontend/modules/employees/views/Mission.tsx) 和 [shared/domain/employees/runMission.ts](../../shared/domain/employees/runMission.ts) | 目标拆解、人选推荐、分工授权、Pi 摘录交接和简报汇总 |
| [frontend/modules/employees/views/Delivery.tsx](../../frontend/modules/employees/views/Delivery.tsx) 和 [frontend/modules/employees/application/tasks.ts](../../frontend/modules/employees/application/tasks.ts) | 员工私聊、任务调度、稿件编辑与交付 |
| [shared/domain/knowledge/audit.ts](../../shared/domain/knowledge/audit.ts) 与 [frontend/modules/knowledge/views/AuditFiles.tsx](../../frontend/modules/knowledge/views/AuditFiles.tsx) | 选取本公司资料、按行检索、校验工具参数和保存摘引 |
| [shared/domain/platform/work.ts](../../shared/domain/platform/work.ts) 和 [shared/domain/platform/brief.ts](../../shared/domain/platform/brief.ts) | 资料授权、存档校验、原句摘录与出处 |
| [frontend/modules/employees/application/pi.ts](../../frontend/modules/employees/application/pi.ts) 与 [Pi 运行库](../../vendor/pi/README.md) | 使用 Pi Agent Core 和 Pi AI 0.80.3 的浏览器子集，按次注入工具及执行方式 |
| [shared/application/execution.ts](../../shared/application/execution.ts) 与 [frontend/modules/platform/application/dispatch.ts](../../frontend/modules/platform/application/dispatch.ts) | 浏览器与服务共用的 Pi 任务、设计交接、按执行编号收取结果 |

## 会议、项目与文件

| 位置 | 用途 |
| --- | --- |
| [frontend/modules/projects/views/ProjectForms.tsx](../../frontend/modules/projects/views/ProjectForms.tsx) 与 [frontend/modules/collaboration/views/Meeting.tsx](../../frontend/modules/collaboration/views/Meeting.tsx) | 立项、选人、决策、群聊与分工展示 |
| [shared/domain/collaboration/project.ts](../../shared/domain/collaboration/project.ts) 与 [frontend/modules/collaboration/application/team.ts](../../frontend/modules/collaboration/application/team.ts) | 会议状态、任务依赖、存档验证、Pi 调度与取消 |
| [frontend/modules/projects/views/FileCenter.tsx](../../frontend/modules/projects/views/FileCenter.tsx) 与 [frontend/modules/projects/views/Article.tsx](../../frontend/modules/projects/views/Article.tsx) | 按公司查找文件、正文预览和逐行批注 |
| [shared/domain/projects/review.ts](../../shared/domain/projects/review.ts) 和 [frontend/modules/projects/application/revisions.ts](../../frontend/modules/projects/application/revisions.ts) | 版本、审批、偏好、Pi 返工与迟到结果处理 |
| [shared/domain/projects/diff.ts](../../shared/domain/projects/diff.ts) 与 [frontend/modules/projects/views/RevisionForm.tsx](../../frontend/modules/projects/views/RevisionForm.tsx) | 逐行对比、编辑和返工表单 |
| [frontend/modules/platform/views/Preferences.tsx](../../frontend/modules/platform/views/Preferences.tsx) 与 [frontend/demos/demo.ts](../../frontend/demos/demo.ts) | 部门写法的提议和撤销、独立示例工作室 |
| [frontend/modules/projects/views/ProjectFiles.tsx](../../frontend/modules/projects/views/ProjectFiles.tsx) 与 [frontend/modules/projects/application/cover.ts](../../frontend/modules/projects/application/cover.ts) | 文件预览、下载与本地封面排版 |

## 办公室与场景

使用 React、TypeScript、Three.js 和 esbuild。角色与家具由几何体建模，WebGL 2 不可用时切换到同一场景的软件渲染器。软件渲染的帧率较低。

| 位置 | 用途 |
| --- | --- |
| [shared/domain/office/model.ts](../../shared/domain/office/model.ts) | 公司与任务状态、存档验证 |
| [shared/domain/office/layout.ts](../../shared/domain/office/layout.ts) | 房间、隔断、家具尺寸、示范分区、碰撞与寻路 |
| [frontend/modules/office/views/Builder.tsx](../../frontend/modules/office/views/Builder.tsx)、[frontend/modules/office/views/Blueprint.tsx](../../frontend/modules/office/views/Blueprint.tsx) 和 [frontend/styles/build.css](../../frontend/styles/build.css) | 平面图、绘制交互、属性编辑和分区放大 |
| [frontend/modules/office/application/layoutArt.ts](../../frontend/modules/office/application/layoutArt.ts) | 扩建区、地毯、隔断与家具的 3D 模型 |
| [frontend/modules/office/application/studio.ts](../../frontend/modules/office/application/studio.ts) 与 [frontend/modules/office/views/LightPicker.tsx](../../frontend/modules/office/views/LightPicker.tsx) | 灯光、时段选择、工位提醒与对应操作 |
| [frontend/modules/office/application/office.ts](../../frontend/modules/office/application/office.ts) | 镜头、场景拾取、家具拖动和员工行为 |
| [shared/domain/office/rooms.ts](../../shared/domain/office/rooms.ts) 与 [frontend/modules/office/views/FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) | 楼层导览、房间视角、活动点与通道 |
| [frontend/modules/office/application/life.ts](../../frontend/modules/office/application/life.ts) | 活动邀请、同行等待、派工中断、汇报与宠物行为 |
| [frontend/modules/office/application/wing.ts](../../frontend/modules/office/application/wing.ts) 与 [frontend/demos/fixtures.ts](../../frontend/demos/fixtures.ts) | 新房间、设施与复用的三维模型组件 |
| [frontend/modules/office/application/art.ts](../../frontend/modules/office/application/art.ts) 和 [frontend/modules/office/application/shade.ts](../../frontend/modules/office/application/shade.ts) | 办公室建模、角色动作和接触阴影 |
| [frontend/modules/tools/application/software.ts](../../frontend/modules/tools/application/software.ts) | 无 WebGL 环境的三角形光栅化 |

[返回文档目录](../README.md)
