# Consors 文档

[产品介绍](../README.md) · [启动与第一单](guides/start.md) · [工作状态怎么看](M76.md) · [员工求助时如何补料](M77.md) · [如何验收或退回](M78.md)

## 使用产品

[三端日常界面](guides/daily.md) · [在 Mac 上打开 Consors Desktop](M111.md) · [导入公司、备份与恢复](M112.md) · [安装、后台待办与交稿](M113.md) · [Windows 安装与系统托盘](M114.md) · [签名、安装升级和自动更新](M115.md) · [部署桌面下载与更新站点](M116.md) · [原 Swift 离线版](M62.md)

| 我想做什么 | 从这里开始 |
| --- | --- |
| 描述需求，让 AI 招人、分工、开关能力和派工 | [公司助手](guides/company-assistant.md) · [58 项业务清单](architecture/business-tools.md) · [327 项线上进度](acceptance/M110-online.md) · [受控验收](acceptance/M110-dialogs.md) |
| 开公司、招员工、布置办公区 | [办公室与员工](guides/office.md) |
| 让一名员工摘录、查证或交稿 | [私聊交付与工具权限](guides/personal.md) |
| 让同事分工、复核并解决分歧 | [团队派工](guides/team.md) · [协商示例](M74.md) · [保存个人经验](M75.md) · [管理长期记忆](M79.md) |
| 开选题会、批注返工、验收文件 | [会议与审稿](guides/projects.md) · [交付包](M66.md) |
| 接入模型、限制花费、找回后台任务 | [模型与预算](guides/models.md) · [跨入口执行与恢复](M80.md) |
| 直接让员工处理工作、验收和采用交稿 | [私聊、团队、会议、项目、群聊与周期计划](M81.md) |
| 查看员工之间的邀请、建议和改派结果 | [员工自主通信与协商](M82.md) |
| 为员工安装、更新、回退工具和核对调用 | [统一工具与插件生态](M83.md) |
| 员工等证据时补充材料、静默或取消 | [事件驱动与自主唤醒](M84.md) |
| 升级工作存储、备份与复测读取开销 | [存储与运行性能治理](M85.md) |
| 从本机应用派单、跟踪进度和验收交稿 | [开放平台与 SDK](M86.md) · [接入指南与示例](guides/sdk.md) |
| 验证模型会不会在缺料时停下、按需复核或交稿 | [员工自主行为评测](M87.md) · [评测指南](guides/evaluation.md) |
| 让员工自主派工，回到原入口补证、查进度和验收 | [全入口自主执行](M88.md) · [跨入口设计](../specs/088-m88/plan.md) |
| 查看同事为什么反对、负责人如何取舍 | [自主协商](M89.md) · [决策过程](architecture/dissent.md) |
| 分类、压缩、更正或遗忘员工记忆 | [记忆操作](M90.md) · [授权检索](architecture/memory-recall.md) |
| 管理数据库、员工排队与运行告警 | [连接与恢复](M91.md) · [公平排队](M92.md) · [工单诊断](M93.md) |
| 对比模型、验证费用与缓存 | [模型路由评测](M94.md) |
| 安装插件、授权受限操作、交付办公文件 | [本地插件市场](M95.md) · [员工沙箱](M96.md) · [办公连接器](M97.md) |
| 管理知识出处、换设备和接入第三方应用 | [知识库](M98.md) · [设备交接](M99.md) · [SDK 2.0](M100.md) |
| 导出公司、换设备、恢复备份 | [存档与同步](guides/storage.md) |
| 配置集中数据库、迁移和部署 | [数据库选择与迁移](guides/postgres.md) · [部署独立同步站](guides/team-deploy.md) · [浏览器数据归属](architecture/browser-storage.md) |

## 设计与开发

- [M111–M114 桌面端开发计划](roadmap/M111-M114.md)记录 Mac 独立启动、工作区恢复、后台提醒、Web 兼容和 Windows 移植的验收顺序。
- [M101–M110 开发计划](roadmap/M101-M110.md)记录公司助手、组织授权、项目交付、经营分析及精简界面的接入与验收。
- [M87–M100 需求规划](roadmap/M87-M100.md)列出自主行为评测、生产基础设施、员工工具和开放平台的目标、依赖与验收场景。
- [M79–M86 需求规划](roadmap/M79-M86.md)记录从长期记忆到首版 SDK 的设计范围。
- [产品需求](agent-working-prd.md)记录业务场景和验收条件。[模块设计](../specs/README.md)按编号关联需求、实现与验证任务。
- [架构总览](architecture.md)说明前后端与共享层的分工。[源码导览](architecture/source-map.md)按功能找文件，[依赖表](architecture/modules.md)查模块间的调用关系。
- [后端 TypeScript 开发与迁移](development/backend-typescript.md)说明新增模块、兼容导入、分层与[验证记录](acceptance/backend-typescript.md)。
- [贡献指南](../CONTRIBUTING.md)介绍如何搭建开发环境和提交改动。[开发与打包](development/workflow.md)列出构建、分模块测试、专项检查和分发命令。

## 工作记录与验收

| 要查的内容 | 记录 |
| --- | --- |
| 某次更新带来了什么，如何试用 | [版本记录](history/versions.md) |
| 各阶段交付了什么，有哪些限制 | [里程碑与功能入口](history/milestones.md) |
| 哪次提交改了这个功能，相关文档在哪里 | `git log --oneline -- <路径>` 或 `git log --oneline --grep=M48`；早期的[按主题查提交](history/commits.md)已冻结 |
| 聊天、原入口操作、知识管理与文件历史 | [工作台复验](acceptance/office-follow-up.md) |
| 目标项目交接、预算和派工授权 | [目标项目复验](acceptance/goal-projects.md) |
| 29 项待验证条件的后续本机复验 | [独立站恢复、办公线程、应用确认与迟到发票](acceptance/deployment-follow-up.md) |
| 31 项待验证条件的后续本机复验 | [原生交付、跨页接续和主备切换](acceptance/local-follow-up.md) |
| 上轮 40 项待验证条件 | [隔离复验](acceptance/local-verification.md) |
| 具体测过什么，还有什么要验证 | [验收与待复验清单](acceptance/README.md) |
| 员工聊天、交稿与验收有哪些体验问题 | [办公室跨入口实测](acceptance/office-usability.md) · [修复与复验](acceptance/office-fixes.md) |
