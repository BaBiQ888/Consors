# 按主题查提交（已冻结）

> 本页于 2026-12-26 冻结，不再随提交更新。查某个功能的提交请用 `git log --oneline -- <路径>`、`git log --oneline --grep=M48`，或打开 GitHub 上对应路径的提交历史。每次提交的动机、验证和回退方式都写在提交正文里。

从功能找到相关提交及其说明。完整时间线和每次改动的差异见 [GitHub 提交历史](https://github.com/BaBiQ888/Consors/commits/main/)。要查某次交付的验证范围，请看[验收清单](../acceptance/README.md)。

## 员工与协作

| 提交 | 交付内容 | 参考文档 |
| --- | --- | --- |
| [线上公司助手](https://github.com/BaBiQ888/Consors/commits/main/tests/company-online.test.mjs) | 按权限提供工具，用 Gemini 免费层续测，修正参数编码、操作选择及终止条件 | [分项实测](../acceptance/M110-online.md) |
| [公司助手对话复验](https://github.com/BaBiQ888/Consors/commits/main/tests/goals-coverage.test.mjs) | 回放独立模型选择并核对 329 项操作，修正模型设置、消息和隔离运行回执 | [逐项记录](../acceptance/M110-dialogs.md) |
| [工作台业务接入](https://github.com/BaBiQ888/Consors/commits/main/frontend/modules/employees/application/business) | 逐项登记业务动作，确认后按状态续办，保留系统授权 | [核对清单](../architecture/business-tools.md) · [复验](../acceptance/M101-M110.md) |
| [公司助手业务工具](https://github.com/BaBiQ888/Consors/commits/main/shared/contracts/company-assistant.ts) | 招聘与能力管理、共享知识、主管组队、调度、办公交付、预算及日常入口 | [计划](../roadmap/M101-M110.md) · [复验](../acceptance/M101-M110.md) |
| [模型配置保存](https://github.com/BaBiQ888/Consors/commits/main/frontend/modules/employees/views/ModelConnections.tsx) | 明确保存条件，单独修改报价并保留原连接 | [设计](../../specs/033-m33/plan.md) · [复验](../acceptance/model-connections.md#保存连接与修改单价) |
| [模型连接诊断](https://github.com/BaBiQ888/Consors/commits/main/backend/src/providers/response.ts) | 私聊与自主工作显示连接故障类别，原回执保持待核对 | [设计](../../specs/033-m33/plan.md) · [复验](../acceptance/model-connections.md#连接失败与恢复) |
| [员工发言提交记录](https://github.com/BaBiQ888/Consors/commits/main/frontend/modules/employees/hooks/useStaffChat.ts) | 移除预设回复、计时交付和模拟计费，稳定走动时的菜单 | [设计](../../specs/088-m88/plan.md) · [复验](../acceptance/real-office.md) |
| [员工聊天提交记录](https://github.com/BaBiQ888/Consors/commits/main/frontend/modules/employees/hooks/useStaffChat.ts) | 小人头顶菜单、直接聊天和预算入口 | [设计](../../specs/088-m88/plan.md) · [复验](../acceptance/office-chat.md) |
| [正式界面提交记录](https://github.com/BaBiQ888/Consors/commits/main/tests/office-production.test.mjs) | 去除工程编号、测试入口与轮次控件 | [设计](../../specs/088-m88/plan.md) · [复验](../acceptance/office-production.md) |
| [办公室交互提交记录](https://github.com/BaBiQ888/Consors/commits/main/frontend/app/hooks/useOfficeInteraction.ts) | 员工侧栏、拖放与工作台精简 | [设计](../../specs/088-m88/plan.md) · [复验](../acceptance/office-interactions.md) |
| [模型连接提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/033-m33) | 多协议、连接管理与员工调用 | [设计](../../specs/033-m33/plan.md) · [复验](../acceptance/model-connections.md) |
| [M100 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/100-m100) | 多应用授权、轮换、订阅与 v1 兼容 | [设计](../../specs/100-m100/plan.md) · [复验](../acceptance/M100-M100.md) |
| [M99 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/099-m99) | 跨设备接续、补料审批与撤销 | [设计](../../specs/099-m99/plan.md) · [复验](../acceptance/M99-M99.md) |
| [M98 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/098-m98) | 版本化知识、授权检索与出处核对 | [设计](../../specs/098-m98/plan.md) · [复验](../acceptance/M98-M98.md) |
| [M97 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/097-m97) | 限定测试账号、去重回执与 Office 交付 | [设计](../../specs/097-m97/plan.md) · [复验](../acceptance/M97-M97.md) |
| [M96 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/096-m96) | 公开网页接管、受限桌面和隔离运算 | [设计](../../specs/096-m96/plan.md) · [复验](../acceptance/M96-M96.md) |
| [M95 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/095-m95) | 本地市场、依赖、回退和员工撤权 | [设计](../../specs/095-m95/plan.md) · [复验](../acceptance/M95-M95.md) |
| [M94 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/094-m94) | 评测集比较、缓存观测与预算选路 | [设计](../../specs/094-m94/plan.md) · [复验](../acceptance/M94-M94.md) |
| [M93 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/093-m93) | 工单定位、资源告警与隔离观测 | [设计](../../specs/093-m93/plan.md) · [复验](../acceptance/M93-M93.md) |
| [M92 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/092-m92) | 公平调度和排队租约 | [设计](../../specs/092-m92/plan.md) · [复验](../acceptance/M92-M92.md) |
| [M91 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/091-m91) | 数据库连接上限与故障恢复 | [设计](../../specs/091-m91/plan.md) · [复验](../acceptance/M91-M91.md) |
| [M89 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/089-m89) | 协作异议、取舍与局部改派 | [设计](../../specs/089-m89/plan.md) · [复验](../acceptance/M89-M89.md) |
| [M90 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/090-m90) | 分层授权记忆、检索与更正 | [设计](../../specs/090-m90/plan.md) · [复验](../acceptance/M90-M90.md) |
| [M88 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/088-m88) | 自主执行选择、目标与主管派工、按单补证和跨入口验证 | [使用说明](../M88.md) · [设计](../../specs/088-m88/plan.md) · [复验](../acceptance/M88-M88.md) |
| [M87 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/087-m87) | 隔离评测、模型接入、行为评分与离线报告对比 | [需求规划](../roadmap/M87-M100.md) · [设计](../../specs/087-m87/plan.md) · [复验](../acceptance/M87-M87.md) |
| [M86 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/086-m86) | 版本化工作接口、员工范围、Node SDK 和独立示例 | [使用](../M86.md) · [设计](../../specs/086-m86/plan.md) · [复验](../acceptance/M86-M86.md) |
| [M85 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/085-m85) | 工作存储、按来源查阅、附件与迁移 | [使用](../M85.md) · [设计](../../specs/085-m85/plan.md) · [复验](../acceptance/M85-M85.md) |
| [M84 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/084-m84) | 事件订阅、按版本唤醒与人工介入 | [使用](../M84.md) · [设计](../../specs/084-m84/plan.md) · [复验](../acceptance/M84-M84.md) |
| [M83 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/083-m83) | 工具契约、扩展版本与名单、逐次审批和用量 | [使用](../M83.md) · [设计](../../specs/083-m83/plan.md) · [复验](../acceptance/M83-M83.md) |
| [M82 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/082-m82) | 同事发现、邀请意愿、按分项改派和超时恢复 | [使用](../M82.md) · [设计](../../specs/082-m82/plan.md) · [复验](../acceptance/M82-M82.md) |
| [M81 提交记录](https://github.com/BaBiQ888/Consors/commits/main/specs/081-m81) | 六类来源派工、按版本采用与周期授权 | [使用](../M81.md) · [设计](../../specs/081-m81/plan.md) · [复验](../acceptance/M81-M81.md) |
| [M80 提交记录](https://github.com/BaBiQ888/Consors/commits/main/backend/src/modules/runtime) | 统一命令、员工执行、调用核对与恢复 | [操作](../M80.md) · [设计](../../specs/080-m80/plan.md) · [复验](../acceptance/M80-M80.md) |
| [M79.5 提交记录](https://github.com/BaBiQ888/Consors/commits/main/backend/src/infrastructure/storage) | 双库、迁移、资源接口和团队部署 | [数据库指南](../guides/postgres.md) · [设计](../../specs/079-m79.5/plan.md) · [复验](../acceptance/M79.5-M79.5.md) |
| [M79 提交记录](https://github.com/BaBiQ888/Consors/commits/main/docs/M79.md) | 持久化员工摘要、按需读取与授权撤销，规划后续迭代 | [需求规划](../roadmap/M79-M86.md) · [操作说明](../M79.md) · [复验记录](../acceptance/M79-M79.md) |
| [M78 提交记录](https://github.com/BaBiQ888/Consors/commits/main/docs/M78.md) | 按稿验收，重新授权返工和旧稿工具，跨入口追溯 | [操作说明](../M78.md) · [复验记录](../acceptance/M78-M78.md) |
| [M77 提交记录](https://github.com/BaBiQ888/Consors/commits/main/docs/M77.md) | 求助后补料续办，按单重新授权和追溯 | [操作说明](../M77.md) · [复验记录](../acceptance/M77-M77.md) |
| [5632667](https://github.com/BaBiQ888/Consors/commit/563266728c10333a2c3b57322ee934453962ff8c) | M76 统一工作状态和自主决策，旧任务可重新授权后转派 | [操作说明](../M76.md) · [复验记录](../acceptance/M76-M76.md) |
| [cf115e1](https://github.com/BaBiQ888/Consors/commit/cf115e197d6d1ed699829241b49a48e9f9c68038) | 汇总交付到 M75，包含工作台、工具、长期会话、协商和经验 | [里程碑](milestones.md) · [个人经验](../M75.md) |
| [5cfa5d8](https://github.com/BaBiQ888/Consors/commit/5cfa5d8f5f41a2c539a9ef3fc50247f3f05df2be) | M11 主管分工、跨部门授权与汇报 | [主管托管](../guides/team.md) |
| [9ed4927](https://github.com/BaBiQ888/Consors/commit/9ed49272e1baa0c8cca062b39e1aa1ef62e3ed4c) | M8 单个员工的模型、工具与权限设置 | [员工设置](../guides/personal.md) |
| [1d919df](https://github.com/BaBiQ888/Consors/commit/1d919df91893162244c998b05915ec91c7e17804) | M7 目标拆解与员工成长 | [团队派工](../guides/team.md) |
| [ef02f0b](https://github.com/BaBiQ888/Consors/commit/ef02f0b34aae9d1852a21814ec82484b4a1a6197) | M6 根据来源查证、保留原句和行号 | [资料核查](../guides/personal.md) |
| [a2f22a2](https://github.com/BaBiQ888/Consors/commit/a2f22a257aa1d2925bb960759a0ad490b347404b) | M2 私聊摘录、文件交付与可选模型 | [私聊交付](../guides/personal.md) |

## 项目与交付

| 提交 | 交付内容 | 参考文档 |
| --- | --- | --- |
| [044d03d](https://github.com/BaBiQ888/Consors/commit/044d03d2645cc7725cb28a8788cd4521717e4c6d) | M5 后台队列、预算控制与重启恢复 | [模型与预算](../guides/models.md) |
| [37368d4](https://github.com/BaBiQ888/Consors/commit/37368d4d2f2bb26f01c98aafc11f391b668e50f5) | M4 文件版本、批注返工与部门偏好 | [审阅文件](../guides/projects.md) |
| [513db8c](https://github.com/BaBiQ888/Consors/commit/513db8c33dca68d6ada4e6a8c5ee7a1eca077bdf) | M3 召开会议、记录决策并派工 | [主持选题会](../guides/projects.md) |

## 办公室与经营

| 提交 | 交付内容 | 参考文档 |
| --- | --- | --- |
| [8ed9532](https://github.com/BaBiQ888/Consors/commit/8ed95325ba0b726b8527423f58cbd3065a9254b1) | M10 扩建、分区与隔断 | [布置办公室](../guides/office.md) |
| [11547ff](https://github.com/BaBiQ888/Consors/commit/11547ff46c301ad2565ff7965832ec5b6ad972db) | M9 房间导览、员工互动与宠物 | [楼层导览](../guides/office.md) |
| [5aad2e2](https://github.com/BaBiQ888/Consors/commit/5aad2e2fa6cb202772242627035cbf9af9a7b3dd) | M1 交互式办公室、演示任务与本地存档 | [公司存档](../guides/storage.md) |

## 工程与文档

| 提交 | 交付内容 | 参考文档 |
| --- | --- | --- |
| [独立网页更新](https://github.com/BaBiQ888/Consors/commits/main/frontend/host/page.mjs) | 刷新时识别新构建，保留后端和原地址 | [复验](../acceptance/office-refresh.md) |
| [72e0d7b](https://github.com/BaBiQ888/Consors/commit/72e0d7b7bb52e43326a4d34da3b70b460a0b04d4) | 约定提交、推送和远端核验流程 | [项目规范](../../agent.md) |
| [a75f435](https://github.com/BaBiQ888/Consors/commit/a75f435ecc22274a6e4f9d663ac67ff8a5ca2f24) | 统一启动和分模块验收命令 | [开发与打包](../development/workflow.md) |
| [ed9443e](https://github.com/BaBiQ888/Consors/commit/ed9443e786a7825dcea105d3d20ff353e922681a) | 建立产品需求和办公室概念图 | [产品需求](../agent-working-prd.md) |

产品首页、操作指南、开发资料和交付记录已分开维护。查阅[文档目录](../README.md)或[首页变更历史](https://github.com/BaBiQ888/Consors/commits/main/README.md)。

[返回文档目录](../README.md)
