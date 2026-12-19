<!-- 由 npm run architecture 生成 -->

# 业务分层与依赖索引

[架构决策](../architecture.md) · [设计总表](../../specs/README.md)

共 461 个源文件。表中的依赖包含静态导入、明确路径的动态导入和类型引用。当前端或服务注入函数、通过网络通信、收发事件时，请同时看模块设计。点击文件可进源码，使用 npm run impact -- 跟随文件路径查受影响的设计和回归。

## 前端 · 应用外壳 · 51

组装页面、路由、公司切换、提交失败后的恢复。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/app/OfficeShell.tsx](../../frontend/app/OfficeShell.tsx) | 11 / 1 | [M1](../../specs/001-m01/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/app/Operations.tsx](../../frontend/app/Operations.tsx) | 13 / 1 | [M44](../../specs/044-m44/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/app/application/backupActions.ts](../../frontend/app/application/backupActions.ts) | 3 / 1 | — |
| [frontend/app/application/employeeActions.ts](../../frontend/app/application/employeeActions.ts) | 8 / 1 | — |
| [frontend/app/application/formCommands.ts](../../frontend/app/application/formCommands.ts) | 4 / 1 | — |
| [frontend/app/application/projectActions.ts](../../frontend/app/application/projectActions.ts) | 6 / 1 | — |
| [frontend/app/application/routes.ts](../../frontend/app/application/routes.ts) | 0 / 5 | — |
| [frontend/app/application/transactions.ts](../../frontend/app/application/transactions.ts) | 3 / 1 | — |
| [frontend/app/hooks/useAssignments.ts](../../frontend/app/hooks/useAssignments.ts) | 9 / 4 | — |
| [frontend/app/hooks/useCompanies.ts](../../frontend/app/hooks/useCompanies.ts) | 8 / 4 | [M3](../../specs/003-m03/plan.md) |
| [frontend/app/hooks/useForms.ts](../../frontend/app/hooks/useForms.ts) | 8 / 1 | — |
| [frontend/app/hooks/useLayout.ts](../../frontend/app/hooks/useLayout.ts) | 4 / 5 | [M10](../../specs/010-m10/plan.md) |
| [frontend/app/hooks/useNavigation.ts](../../frontend/app/hooks/useNavigation.ts) | 4 / 10 | — |
| [frontend/app/hooks/useOverview.ts](../../frontend/app/hooks/useOverview.ts) | 9 / 6 | [M20](../../specs/020-m20/plan.md) |
| [frontend/app/hooks/useScene.ts](../../frontend/app/hooks/useScene.ts) | 7 / 1 | — |
| [frontend/app/hooks/useSession.ts](../../frontend/app/hooks/useSession.ts) | 10 / 12 | — |
| [frontend/app/hooks/useShell.ts](../../frontend/app/hooks/useShell.ts) | 13 / 22 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/main.tsx](../../frontend/app/main.tsx) | 2 / 0 | [M28](../../specs/028-m28/plan.md) |
| [frontend/app/views/ActiveDialog.tsx](../../frontend/app/views/ActiveDialog.tsx) | 6 / 1 | — |
| [frontend/app/views/CompaniesPage.tsx](../../frontend/app/views/CompaniesPage.tsx) | 1 / 1 | — |
| [frontend/app/views/Dashboard.tsx](../../frontend/app/views/Dashboard.tsx) | 8 / 1 | — |
| [frontend/app/views/EmployeeDialog.tsx](../../frontend/app/views/EmployeeDialog.tsx) | 5 / 1 | — |
| [frontend/app/views/EmployeePage.tsx](../../frontend/app/views/EmployeePage.tsx) | 9 / 1 | — |
| [frontend/app/views/LayoutPage.tsx](../../frontend/app/views/LayoutPage.tsx) | 4 / 1 | — |
| [frontend/app/views/LayoutToolbar.tsx](../../frontend/app/views/LayoutToolbar.tsx) | 1 / 1 | — |
| [frontend/app/views/MeetingPage.tsx](../../frontend/app/views/MeetingPage.tsx) | 4 / 1 | — |
| [frontend/app/views/NavigationBar.tsx](../../frontend/app/views/NavigationBar.tsx) | 1 / 1 | — |
| [frontend/app/views/OfficeForm.tsx](../../frontend/app/views/OfficeForm.tsx) | 7 / 1 | [M25](../../specs/025-m25/plan.md) |
| [frontend/app/views/OfficeHelp.tsx](../../frontend/app/views/OfficeHelp.tsx) | 1 / 1 | — |
| [frontend/app/views/OfficeStage.tsx](../../frontend/app/views/OfficeStage.tsx) | 4 / 1 | — |
| [frontend/app/views/ProjectDialog.tsx](../../frontend/app/views/ProjectDialog.tsx) | 4 / 1 | — |
| [frontend/app/views/ProjectsPage.tsx](../../frontend/app/views/ProjectsPage.tsx) | 7 / 1 | — |
| [frontend/app/views/Rows.tsx](../../frontend/app/views/Rows.tsx) | 6 / 5 | — |
| [frontend/app/views/SideActions.tsx](../../frontend/app/views/SideActions.tsx) | 2 / 1 | — |
| [frontend/app/views/SidePanel.tsx](../../frontend/app/views/SidePanel.tsx) | 12 / 1 | — |
| [frontend/app/views/TaskPage.tsx](../../frontend/app/views/TaskPage.tsx) | 6 / 1 | — |
| [frontend/app/views/TeamPage.tsx](../../frontend/app/views/TeamPage.tsx) | 4 / 1 | — |
| [frontend/app/views/TopBar.tsx](../../frontend/app/views/TopBar.tsx) | 4 / 1 | — |
| [frontend/app/views/VersionDialog.tsx](../../frontend/app/views/VersionDialog.tsx) | 3 / 1 | — |
| [frontend/app/views/display.tsx](../../frontend/app/views/display.tsx) | 1 / 11 | — |
| [frontend/app/workbench/Connections.tsx](../../frontend/app/workbench/Connections.tsx) | 2 / 1 | — |
| [frontend/app/workbench/Panel.tsx](../../frontend/app/workbench/Panel.tsx) | 4 / 1 | — |
| [frontend/app/workbench/PanelExtras.tsx](../../frontend/app/workbench/PanelExtras.tsx) | 8 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/app/workbench/WorkEntryProvider.tsx](../../frontend/app/workbench/WorkEntryProvider.tsx) | 2 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/app/workbench/WorkbenchHome.tsx](../../frontend/app/workbench/WorkbenchHome.tsx) | 13 / 1 | — |
| [frontend/app/workbench/bindings.ts](../../frontend/app/workbench/bindings.ts) | 10 / 1 | [M23](../../specs/023-m23/plan.md) |
| [frontend/app/workbench/contracts.ts](../../frontend/app/workbench/contracts.ts) | 1 / 6 | — |
| [frontend/app/workbench/navigation.ts](../../frontend/app/workbench/navigation.ts) | 1 / 1 | [M68](../../specs/068-m68/plan.md) |
| [frontend/app/workbench/portfolio.ts](../../frontend/app/workbench/portfolio.ts) | 2 / 1 | — |
| [frontend/app/workbench/registry.ts](../../frontend/app/workbench/registry.ts) | 56 / 5 | [M44](../../specs/044-m44/plan.md) |
| [frontend/app/workbench/useWorkbench.ts](../../frontend/app/workbench/useWorkbench.ts) | 7 / 2 | — |

## 前端 · 业务模块 · 177

办公室、员工、协作、项目、平台、知识、工具、组织和质量。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/modules/collaboration/application/collaboration.ts](../../frontend/modules/collaboration/application/collaboration.ts) | 2 / 1 | [M41](../../specs/041-m41/plan.md) |
| [frontend/modules/collaboration/application/entryNotes.ts](../../frontend/modules/collaboration/application/entryNotes.ts) | 5 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/collaboration/application/inbox.ts](../../frontend/modules/collaboration/application/inbox.ts) | 3 / 2 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/application/negotiation.ts](../../frontend/modules/collaboration/application/negotiation.ts) | 9 / 1 | [M51](../../specs/051-m51/plan.md) |
| [frontend/modules/collaboration/application/team.ts](../../frontend/modules/collaboration/application/team.ts) | 8 / 4 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/collaboration/views/CollaborationPanel.tsx](../../frontend/modules/collaboration/views/CollaborationPanel.tsx) | 3 / 1 | [M41](../../specs/041-m41/plan.md) |
| [frontend/modules/collaboration/views/InboxBell.tsx](../../frontend/modules/collaboration/views/InboxBell.tsx) | 3 / 3 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/views/InboxPanel.tsx](../../frontend/modules/collaboration/views/InboxPanel.tsx) | 5 / 1 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/views/Meeting.tsx](../../frontend/modules/collaboration/views/Meeting.tsx) | 10 / 4 | [M3](../../specs/003-m03/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/modules/collaboration/views/MeetingsPanel.tsx](../../frontend/modules/collaboration/views/MeetingsPanel.tsx) | 10 / 1 | [M16](../../specs/016-m16/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/modules/collaboration/views/NegotiationPanel.tsx](../../frontend/modules/collaboration/views/NegotiationPanel.tsx) | 6 / 1 | [M51](../../specs/051-m51/plan.md) |
| [frontend/modules/collaboration/views/PartnershipsPanel.tsx](../../frontend/modules/collaboration/views/PartnershipsPanel.tsx) | 5 / 1 | [M23](../../specs/023-m23/plan.md) |
| [frontend/modules/collaboration/views/TeamworkPanel.tsx](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) | 16 / 1 | [M13](../../specs/013-m13/plan.md)、[M25](../../specs/025-m25/plan.md)、[M27](../../specs/027-m27/plan.md)、[M29](../../specs/029-m29/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/application/assignment.ts](../../frontend/modules/employees/application/assignment.ts) | 2 / 2 | [M2](../../specs/002-m02/plan.md) |
| [frontend/modules/employees/application/decisions.ts](../../frontend/modules/employees/application/decisions.ts) | 8 / 1 | [M48](../../specs/048-m48/plan.md) |
| [frontend/modules/employees/application/entryActor.ts](../../frontend/modules/employees/application/entryActor.ts) | 3 / 2 | — |
| [frontend/modules/employees/application/pi.ts](../../frontend/modules/employees/application/pi.ts) | 5 / 32 | [M2](../../specs/002-m02/plan.md)、[M30](../../specs/030-m30/plan.md) |
| [frontend/modules/employees/application/planning.ts](../../frontend/modules/employees/application/planning.ts) | 10 / 1 | [M43](../../specs/043-m43/plan.md) |
| [frontend/modules/employees/application/tasks.ts](../../frontend/modules/employees/application/tasks.ts) | 11 / 1 | [M2](../../specs/002-m02/plan.md) |
| [frontend/modules/employees/hooks/entryClient.ts](../../frontend/modules/employees/hooks/entryClient.ts) | 4 / 7 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/hooks/entryConsent.ts](../../frontend/modules/employees/hooks/entryConsent.ts) | 5 / 1 | — |
| [frontend/modules/employees/hooks/harnessClient.ts](../../frontend/modules/employees/hooks/harnessClient.ts) | 8 / 20 | [M68](../../specs/068-m68/plan.md)、[M69](../../specs/069-m69/plan.md)、[M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/hooks/invitations.ts](../../frontend/modules/employees/hooks/invitations.ts) | 1 / 2 | [M82](../../specs/082-m82/plan.md) |
| [frontend/modules/employees/hooks/toolActivity.ts](../../frontend/modules/employees/hooks/toolActivity.ts) | 1 / 1 | [M83](../../specs/083-m83/plan.md) |
| [frontend/modules/employees/hooks/useExperience.ts](../../frontend/modules/employees/hooks/useExperience.ts) | 3 / 3 | [M75](../../specs/075-m75/plan.md) |
| [frontend/modules/employees/hooks/useMemoryDesk.ts](../../frontend/modules/employees/hooks/useMemoryDesk.ts) | 2 / 1 | [M79](../../specs/079-m79/plan.md) |
| [frontend/modules/employees/hooks/useMemoryIndex.ts](../../frontend/modules/employees/hooks/useMemoryIndex.ts) | 2 / 2 | [M79](../../specs/079-m79/plan.md) |
| [frontend/modules/employees/hooks/useWorkStatus.ts](../../frontend/modules/employees/hooks/useWorkStatus.ts) | 2 / 1 | [M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/hooks/workTransfer.ts](../../frontend/modules/employees/hooks/workTransfer.ts) | 3 / 4 | [M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/AgentSettings.tsx](../../frontend/modules/employees/views/AgentSettings.tsx) | 5 / 7 | [M8](../../specs/008-m08/plan.md) |
| [frontend/modules/employees/views/AutonomousSchedules.tsx](../../frontend/modules/employees/views/AutonomousSchedules.tsx) | 7 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/views/Career.tsx](../../frontend/modules/employees/views/Career.tsx) | 2 / 3 | — |
| [frontend/modules/employees/views/Continuation.tsx](../../frontend/modules/employees/views/Continuation.tsx) | 1 / 1 | [M77](../../specs/077-m77/plan.md) |
| [frontend/modules/employees/views/DecisionsPanel.tsx](../../frontend/modules/employees/views/DecisionsPanel.tsx) | 5 / 1 | [M48](../../specs/048-m48/plan.md) |
| [frontend/modules/employees/views/Delivery.tsx](../../frontend/modules/employees/views/Delivery.tsx) | 20 / 6 | [M2](../../specs/002-m02/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/views/DeliveryReview.tsx](../../frontend/modules/employees/views/DeliveryReview.tsx) | 2 / 1 | [M78](../../specs/078-m78/plan.md) |
| [frontend/modules/employees/views/EntryArchive.tsx](../../frontend/modules/employees/views/EntryArchive.tsx) | 5 / 3 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/views/EntryConsent.tsx](../../frontend/modules/employees/views/EntryConsent.tsx) | 9 / 2 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [frontend/modules/employees/views/EntryWork.tsx](../../frontend/modules/employees/views/EntryWork.tsx) | 7 / 4 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/views/ExperienceDesk.tsx](../../frontend/modules/employees/views/ExperienceDesk.tsx) | 2 / 1 | [M75](../../specs/075-m75/plan.md) |
| [frontend/modules/employees/views/HarnessDesk.tsx](../../frontend/modules/employees/views/HarnessDesk.tsx) | 20 / 3 | [M68](../../specs/068-m68/plan.md)、[M71](../../specs/071-m71/plan.md)、[M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/views/InvitationProgress.tsx](../../frontend/modules/employees/views/InvitationProgress.tsx) | 2 / 1 | [M82](../../specs/082-m82/plan.md) |
| [frontend/modules/employees/views/MemoryChoice.tsx](../../frontend/modules/employees/views/MemoryChoice.tsx) | 1 / 1 | [M79](../../specs/079-m79/plan.md) |
| [frontend/modules/employees/views/MemoryDesk.tsx](../../frontend/modules/employees/views/MemoryDesk.tsx) | 5 / 1 | [M79](../../specs/079-m79/plan.md) |
| [frontend/modules/employees/views/Mission.tsx](../../frontend/modules/employees/views/Mission.tsx) | 10 / 2 | [M7](../../specs/007-m07/plan.md) |
| [frontend/modules/employees/views/ModelsPanel.tsx](../../frontend/modules/employees/views/ModelsPanel.tsx) | 5 / 1 | [M33](../../specs/033-m33/plan.md) |
| [frontend/modules/employees/views/NegotiationProgress.tsx](../../frontend/modules/employees/views/NegotiationProgress.tsx) | 1 / 1 | [M74](../../specs/074-m74/plan.md) |
| [frontend/modules/employees/views/OperationsPanel.tsx](../../frontend/modules/employees/views/OperationsPanel.tsx) | 8 / 1 | [M12](../../specs/012-m12/plan.md) |
| [frontend/modules/employees/views/PlanningPanel.tsx](../../frontend/modules/employees/views/PlanningPanel.tsx) | 4 / 1 | [M43](../../specs/043-m43/plan.md) |
| [frontend/modules/employees/views/SchedulingPanel.tsx](../../frontend/modules/employees/views/SchedulingPanel.tsx) | 13 / 1 | [M35](../../specs/035-m35/plan.md) |
| [frontend/modules/employees/views/SessionNotice.tsx](../../frontend/modules/employees/views/SessionNotice.tsx) | 5 / 5 | [M8](../../specs/008-m08/plan.md)、[M68](../../specs/068-m68/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/SupervisorPanel.tsx](../../frontend/modules/employees/views/SupervisorPanel.tsx) | 10 / 4 | [M11](../../specs/011-m11/plan.md) |
| [frontend/modules/employees/views/ToolActivity.tsx](../../frontend/modules/employees/views/ToolActivity.tsx) | 2 / 1 | [M83](../../specs/083-m83/plan.md) |
| [frontend/modules/employees/views/WakeControl.tsx](../../frontend/modules/employees/views/WakeControl.tsx) | 1 / 2 | [M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/views/WorkStatus.tsx](../../frontend/modules/employees/views/WorkStatus.tsx) | 4 / 2 | [M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md) |
| [frontend/modules/employees/views/WorkStatusPanel.tsx](../../frontend/modules/employees/views/WorkStatusPanel.tsx) | 2 / 1 | [M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/WorkTransfer.tsx](../../frontend/modules/employees/views/WorkTransfer.tsx) | 5 / 4 | [M8](../../specs/008-m08/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/modules/knowledge/application/context.ts](../../frontend/modules/knowledge/application/context.ts) | 3 / 3 | [M53](../../specs/053-m53/plan.md) |
| [frontend/modules/knowledge/application/memoryStore.ts](../../frontend/modules/knowledge/application/memoryStore.ts) | 3 / 2 | [M54](../../specs/054-m54/plan.md) |
| [frontend/modules/knowledge/application/research.ts](../../frontend/modules/knowledge/application/research.ts) | 8 / 1 | [M34](../../specs/034-m34/plan.md)、[M36](../../specs/036-m36/plan.md) |
| [frontend/modules/knowledge/application/retrieval.ts](../../frontend/modules/knowledge/application/retrieval.ts) | 3 / 1 | [M38](../../specs/038-m38/plan.md) |
| [frontend/modules/knowledge/application/webResearch.ts](../../frontend/modules/knowledge/application/webResearch.ts) | 0 / 4 | [M36](../../specs/036-m36/plan.md)、[M45](../../specs/045-m45/plan.md) |
| [frontend/modules/knowledge/views/AuditFiles.tsx](../../frontend/modules/knowledge/views/AuditFiles.tsx) | 3 / 1 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/knowledge/views/ContextPanel.tsx](../../frontend/modules/knowledge/views/ContextPanel.tsx) | 5 / 1 | [M53](../../specs/053-m53/plan.md) |
| [frontend/modules/knowledge/views/LearningPanel.tsx](../../frontend/modules/knowledge/views/LearningPanel.tsx) | 4 / 1 | [M46](../../specs/046-m46/plan.md) |
| [frontend/modules/knowledge/views/LibraryPanel.tsx](../../frontend/modules/knowledge/views/LibraryPanel.tsx) | 6 / 1 | [M15](../../specs/015-m15/plan.md) |
| [frontend/modules/knowledge/views/MemoryPanel.tsx](../../frontend/modules/knowledge/views/MemoryPanel.tsx) | 3 / 1 | [M34](../../specs/034-m34/plan.md) |
| [frontend/modules/knowledge/views/MemoryStorePanel.tsx](../../frontend/modules/knowledge/views/MemoryStorePanel.tsx) | 5 / 1 | [M54](../../specs/054-m54/plan.md) |
| [frontend/modules/knowledge/views/ResearchPanel.tsx](../../frontend/modules/knowledge/views/ResearchPanel.tsx) | 8 / 1 | — |
| [frontend/modules/knowledge/views/RetrievalPanel.tsx](../../frontend/modules/knowledge/views/RetrievalPanel.tsx) | 5 / 1 | [M38](../../specs/038-m38/plan.md) |
| [frontend/modules/knowledge/views/WebResearchPanel.tsx](../../frontend/modules/knowledge/views/WebResearchPanel.tsx) | 4 / 1 | [M36](../../specs/036-m36/plan.md) |
| [frontend/modules/office/application/art.ts](../../frontend/modules/office/application/art.ts) | 7 / 1 | — |
| [frontend/modules/office/application/layoutArt.ts](../../frontend/modules/office/application/layoutArt.ts) | 2 / 2 | — |
| [frontend/modules/office/application/life.ts](../../frontend/modules/office/application/life.ts) | 5 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/office.ts](../../frontend/modules/office/application/office.ts) | 11 / 1 | [M1](../../specs/001-m01/plan.md)、[M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/application/shade.ts](../../frontend/modules/office/application/shade.ts) | 0 / 2 | — |
| [frontend/modules/office/application/studio.ts](../../frontend/modules/office/application/studio.ts) | 3 / 8 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/office/application/wing.ts](../../frontend/modules/office/application/wing.ts) | 2 / 1 | — |
| [frontend/modules/office/views/Avatar.tsx](../../frontend/modules/office/views/Avatar.tsx) | 1 / 14 | — |
| [frontend/modules/office/views/Blueprint.tsx](../../frontend/modules/office/views/Blueprint.tsx) | 2 / 1 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/Builder.tsx](../../frontend/modules/office/views/Builder.tsx) | 3 / 1 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/ExpansionPanel.tsx](../../frontend/modules/office/views/ExpansionPanel.tsx) | 11 / 1 | [M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) | 2 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/views/IndustriesTemplates.tsx](../../frontend/modules/office/views/IndustriesTemplates.tsx) | 1 / 2 | [M25](../../specs/025-m25/plan.md) |
| [frontend/modules/office/views/Industry.tsx](../../frontend/modules/office/views/Industry.tsx) | 5 / 2 | [M25](../../specs/025-m25/plan.md) |
| [frontend/modules/office/views/LightPicker.tsx](../../frontend/modules/office/views/LightPicker.tsx) | 1 / 1 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/office/views/MacHostPanel.tsx](../../frontend/modules/office/views/MacHostPanel.tsx) | 1 / 1 | [M62](../../specs/062-m62/plan.md) |
| [frontend/modules/office/views/SocialPanel.tsx](../../frontend/modules/office/views/SocialPanel.tsx) | 6 / 1 | [M20](../../specs/020-m20/plan.md) |
| [frontend/modules/office/views/TalentPanel.tsx](../../frontend/modules/office/views/TalentPanel.tsx) | 5 / 1 | [M17](../../specs/017-m17/plan.md) |
| [frontend/modules/office/views/expansionPlan.tsx](../../frontend/modules/office/views/expansionPlan.tsx) | 3 / 1 | — |
| [frontend/modules/organization/application/billing.ts](../../frontend/modules/organization/application/billing.ts) | 0 / 1 | [M61](../../specs/061-m61/plan.md) |
| [frontend/modules/organization/application/expansion.ts](../../frontend/modules/organization/application/expansion.ts) | 7 / 5 | — |
| [frontend/modules/organization/application/tenants.ts](../../frontend/modules/organization/application/tenants.ts) | 0 / 1 | [M59](../../specs/059-m59/plan.md) |
| [frontend/modules/organization/hooks/enterprise.ts](../../frontend/modules/organization/hooks/enterprise.ts) | 1 / 3 | — |
| [frontend/modules/organization/views/BillingPanel.tsx](../../frontend/modules/organization/views/BillingPanel.tsx) | 4 / 1 | [M61](../../specs/061-m61/plan.md) |
| [frontend/modules/organization/views/FinancePanel.tsx](../../frontend/modules/organization/views/FinancePanel.tsx) | 2 / 1 | [M19](../../specs/019-m19/plan.md) |
| [frontend/modules/organization/views/MarketHome.tsx](../../frontend/modules/organization/views/MarketHome.tsx) | 5 / 1 | — |
| [frontend/modules/organization/views/MarketplacePanel.tsx](../../frontend/modules/organization/views/MarketplacePanel.tsx) | 6 / 1 | [M24](../../specs/024-m24/plan.md) |
| [frontend/modules/organization/views/TenantsPanel.tsx](../../frontend/modules/organization/views/TenantsPanel.tsx) | 4 / 1 | [M59](../../specs/059-m59/plan.md) |
| [frontend/modules/platform/application/briefing.ts](../../frontend/modules/platform/application/briefing.ts) | 2 / 1 | [M5](../../specs/005-m05/plan.md) |
| [frontend/modules/platform/application/cloud.ts](../../frontend/modules/platform/application/cloud.ts) | 3 / 19 | [M22](../../specs/022-m22/plan.md)、[M28](../../specs/028-m28/plan.md) |
| [frontend/modules/platform/application/cloudTasks.ts](../../frontend/modules/platform/application/cloudTasks.ts) | 1 / 1 | [M40](../../specs/040-m40/plan.md) |
| [frontend/modules/platform/application/dispatch.ts](../../frontend/modules/platform/application/dispatch.ts) | 9 / 4 | [M2](../../specs/002-m02/plan.md)、[M4](../../specs/004-m04/plan.md) |
| [frontend/modules/platform/application/duty.ts](../../frontend/modules/platform/application/duty.ts) | 7 / 28 | [M5](../../specs/005-m05/plan.md)、[M12](../../specs/012-m12/plan.md)、[M19](../../specs/019-m19/plan.md)、[M29](../../specs/029-m29/plan.md)、[M57](../../specs/057-m57/plan.md) |
| [frontend/modules/platform/application/localSessions.ts](../../frontend/modules/platform/application/localSessions.ts) | 0 / 2 | — |
| [frontend/modules/platform/application/persistentWorkspace.ts](../../frontend/modules/platform/application/persistentWorkspace.ts) | 5 / 1 | [M50](../../specs/050-m50/plan.md) |
| [frontend/modules/platform/application/speechReceipts.ts](../../frontend/modules/platform/application/speechReceipts.ts) | 3 / 1 | [M16](../../specs/016-m16/plan.md) |
| [frontend/modules/platform/application/storage.ts](../../frontend/modules/platform/application/storage.ts) | 2 / 5 | [M1](../../specs/001-m01/plan.md)、[M28](../../specs/028-m28/plan.md) |
| [frontend/modules/platform/application/sync.ts](../../frontend/modules/platform/application/sync.ts) | 4 / 2 | [M31](../../specs/031-m31/plan.md) |
| [frontend/modules/platform/application/workers.ts](../../frontend/modules/platform/application/workers.ts) | 2 / 1 | — |
| [frontend/modules/platform/application/workspace.ts](../../frontend/modules/platform/application/workspace.ts) | 11 / 88 | — |
| [frontend/modules/platform/views/Briefing.tsx](../../frontend/modules/platform/views/Briefing.tsx) | 6 / 5 | [M5](../../specs/005-m05/plan.md) |
| [frontend/modules/platform/views/CloudPanel.tsx](../../frontend/modules/platform/views/CloudPanel.tsx) | 6 / 1 | [M22](../../specs/022-m22/plan.md)、[M31](../../specs/031-m31/plan.md) |
| [frontend/modules/platform/views/CloudRun.tsx](../../frontend/modules/platform/views/CloudRun.tsx) | 1 / 1 | [M22](../../specs/022-m22/plan.md) |
| [frontend/modules/platform/views/CloudTasksPanel.tsx](../../frontend/modules/platform/views/CloudTasksPanel.tsx) | 3 / 1 | [M40](../../specs/040-m40/plan.md) |
| [frontend/modules/platform/views/PersistentWorkspacePanel.tsx](../../frontend/modules/platform/views/PersistentWorkspacePanel.tsx) | 8 / 1 | [M50](../../specs/050-m50/plan.md) |
| [frontend/modules/platform/views/Preferences.tsx](../../frontend/modules/platform/views/Preferences.tsx) | 3 / 2 | — |
| [frontend/modules/platform/views/StoragePanel.tsx](../../frontend/modules/platform/views/StoragePanel.tsx) | 3 / 1 | [M28](../../specs/028-m28/plan.md) |
| [frontend/modules/platform/views/SyncMerge.tsx](../../frontend/modules/platform/views/SyncMerge.tsx) | 2 / 1 | [M31](../../specs/031-m31/plan.md) |
| [frontend/modules/platform/views/WorkersPanel.tsx](../../frontend/modules/platform/views/WorkersPanel.tsx) | 7 / 1 | [M60](../../specs/060-m60/plan.md) |
| [frontend/modules/projects/application/approval.ts](../../frontend/modules/projects/application/approval.ts) | 1 / 1 | [M65](../../specs/065-m65/plan.md) |
| [frontend/modules/projects/application/cover.ts](../../frontend/modules/projects/application/cover.ts) | 1 / 1 | — |
| [frontend/modules/projects/application/desktopActions.ts](../../frontend/modules/projects/application/desktopActions.ts) | 2 / 2 | [M58](../../specs/058-m58/plan.md) |
| [frontend/modules/projects/application/documentsRead.ts](../../frontend/modules/projects/application/documentsRead.ts) | 2 / 3 | [M18](../../specs/018-m18/plan.md)、[M39](../../specs/039-m39/plan.md) |
| [frontend/modules/projects/application/entryRevision.ts](../../frontend/modules/projects/application/entryRevision.ts) | 6 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/projects/application/execution.ts](../../frontend/modules/projects/application/execution.ts) | 9 / 1 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/application/packaging.ts](../../frontend/modules/projects/application/packaging.ts) | 2 / 1 | [M66](../../specs/066-m66/plan.md) |
| [frontend/modules/projects/application/revisions.ts](../../frontend/modules/projects/application/revisions.ts) | 7 / 2 | [M4](../../specs/004-m04/plan.md) |
| [frontend/modules/projects/application/scheduling.ts](../../frontend/modules/projects/application/scheduling.ts) | 7 / 3 | [M63](../../specs/063-m63/plan.md) |
| [frontend/modules/projects/application/worker64.ts](../../frontend/modules/projects/application/worker64.ts) | 2 / 1 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/application/workflow.ts](../../frontend/modules/projects/application/workflow.ts) | 2 / 4 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/ApprovalPanel.tsx](../../frontend/modules/projects/views/ApprovalPanel.tsx) | 4 / 1 | [M65](../../specs/065-m65/plan.md) |
| [frontend/modules/projects/views/Article.tsx](../../frontend/modules/projects/views/Article.tsx) | 0 / 1 | — |
| [frontend/modules/projects/views/DeliveryHub.tsx](../../frontend/modules/projects/views/DeliveryHub.tsx) | 4 / 3 | — |
| [frontend/modules/projects/views/DesktopActionsPanel.tsx](../../frontend/modules/projects/views/DesktopActionsPanel.tsx) | 8 / 1 | [M58](../../specs/058-m58/plan.md) |
| [frontend/modules/projects/views/DocumentsPanel.tsx](../../frontend/modules/projects/views/DocumentsPanel.tsx) | 6 / 1 | [M18](../../specs/018-m18/plan.md) |
| [frontend/modules/projects/views/ExecutionPanel.tsx](../../frontend/modules/projects/views/ExecutionPanel.tsx) | 4 / 1 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/views/FileCenter.tsx](../../frontend/modules/projects/views/FileCenter.tsx) | 6 / 1 | — |
| [frontend/modules/projects/views/PackagingPanel.tsx](../../frontend/modules/projects/views/PackagingPanel.tsx) | 3 / 1 | [M66](../../specs/066-m66/plan.md) |
| [frontend/modules/projects/views/ProceduresPanel.tsx](../../frontend/modules/projects/views/ProceduresPanel.tsx) | 4 / 1 | [M27](../../specs/027-m27/plan.md) |
| [frontend/modules/projects/views/ProjectFiles.tsx](../../frontend/modules/projects/views/ProjectFiles.tsx) | 13 / 1 | [M4](../../specs/004-m04/plan.md) |
| [frontend/modules/projects/views/ProjectForms.tsx](../../frontend/modules/projects/views/ProjectForms.tsx) | 9 / 2 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/projects/views/RetrospectivePanel.tsx](../../frontend/modules/projects/views/RetrospectivePanel.tsx) | 3 / 1 | [M26](../../specs/026-m26/plan.md) |
| [frontend/modules/projects/views/RevisionForm.tsx](../../frontend/modules/projects/views/RevisionForm.tsx) | 10 / 1 | [M4](../../specs/004-m04/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/modules/projects/views/SchedulingPanel.tsx](../../frontend/modules/projects/views/SchedulingPanel.tsx) | 4 / 1 | [M63](../../specs/063-m63/plan.md) |
| [frontend/modules/projects/views/WorkflowCanvas.tsx](../../frontend/modules/projects/views/WorkflowCanvas.tsx) | 2 / 1 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/WorkflowPanel.tsx](../../frontend/modules/projects/views/WorkflowPanel.tsx) | 4 / 1 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/usePngDownload.ts](../../frontend/modules/projects/views/usePngDownload.ts) | 0 / 2 | [M4](../../specs/004-m04/plan.md)、[M18](../../specs/018-m18/plan.md) |
| [frontend/modules/quality/application/aftercare.ts](../../frontend/modules/quality/application/aftercare.ts) | 6 / 1 | — |
| [frontend/modules/quality/application/evaluation.ts](../../frontend/modules/quality/application/evaluation.ts) | 4 / 3 | [M57](../../specs/057-m57/plan.md) |
| [frontend/modules/quality/application/playback.ts](../../frontend/modules/quality/application/playback.ts) | 1 / 1 | [M67](../../specs/067-m67/plan.md) |
| [frontend/modules/quality/application/review.ts](../../frontend/modules/quality/application/review.ts) | 1 / 1 | [M52](../../specs/052-m52/plan.md) |
| [frontend/modules/quality/application/trace.ts](../../frontend/modules/quality/application/trace.ts) | 1 / 22 | [M47](../../specs/047-m47/plan.md) |
| [frontend/modules/quality/application/traces.ts](../../frontend/modules/quality/application/traces.ts) | 7 / 4 | [M47](../../specs/047-m47/plan.md) |
| [frontend/modules/quality/views/AftercareHome.tsx](../../frontend/modules/quality/views/AftercareHome.tsx) | 6 / 2 | — |
| [frontend/modules/quality/views/EvaluationPanel.tsx](../../frontend/modules/quality/views/EvaluationPanel.tsx) | 10 / 1 | [M57](../../specs/057-m57/plan.md) |
| [frontend/modules/quality/views/ModelCheckPanel.tsx](../../frontend/modules/quality/views/ModelCheckPanel.tsx) | 6 / 1 | [M30](../../specs/030-m30/plan.md) |
| [frontend/modules/quality/views/PlaybackPanel.tsx](../../frontend/modules/quality/views/PlaybackPanel.tsx) | 3 / 1 | [M67](../../specs/067-m67/plan.md) |
| [frontend/modules/quality/views/ReviewPanel.tsx](../../frontend/modules/quality/views/ReviewPanel.tsx) | 8 / 1 | [M52](../../specs/052-m52/plan.md) |
| [frontend/modules/quality/views/TracesPanel.tsx](../../frontend/modules/quality/views/TracesPanel.tsx) | 4 / 1 | [M47](../../specs/047-m47/plan.md) |
| [frontend/modules/tools/application/browser.ts](../../frontend/modules/tools/application/browser.ts) | 1 / 1 | [M45](../../specs/045-m45/plan.md) |
| [frontend/modules/tools/application/dynamicBrowser.ts](../../frontend/modules/tools/application/dynamicBrowser.ts) | 2 / 3 | [M48](../../specs/048-m48/plan.md)、[M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/application/integrations.ts](../../frontend/modules/tools/application/integrations.ts) | 1 / 1 | [M37](../../specs/037-m37/plan.md) |
| [frontend/modules/tools/application/plugins.ts](../../frontend/modules/tools/application/plugins.ts) | 3 / 3 | [M55](../../specs/055-m55/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [frontend/modules/tools/application/runtime.ts](../../frontend/modules/tools/application/runtime.ts) | 2 / 3 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/application/sandbox.ts](../../frontend/modules/tools/application/sandbox.ts) | 3 / 1 | [M39](../../specs/039-m39/plan.md) |
| [frontend/modules/tools/application/software.ts](../../frontend/modules/tools/application/software.ts) | 1 / 1 | — |
| [frontend/modules/tools/views/BrowserPanel.tsx](../../frontend/modules/tools/views/BrowserPanel.tsx) | 5 / 1 | [M45](../../specs/045-m45/plan.md) |
| [frontend/modules/tools/views/DynamicBrowserPanel.tsx](../../frontend/modules/tools/views/DynamicBrowserPanel.tsx) | 5 / 1 | [M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/views/DynamicBrowserWindow.tsx](../../frontend/modules/tools/views/DynamicBrowserWindow.tsx) | 4 / 1 | [M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/views/IntegrationsPanel.tsx](../../frontend/modules/tools/views/IntegrationsPanel.tsx) | 4 / 1 | [M37](../../specs/037-m37/plan.md) |
| [frontend/modules/tools/views/PluginsPanel.tsx](../../frontend/modules/tools/views/PluginsPanel.tsx) | 6 / 1 | [M55](../../specs/055-m55/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [frontend/modules/tools/views/Recipes.tsx](../../frontend/modules/tools/views/Recipes.tsx) | 6 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/views/RuntimePanel.tsx](../../frontend/modules/tools/views/RuntimePanel.tsx) | 5 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/views/SandboxPanel.tsx](../../frontend/modules/tools/views/SandboxPanel.tsx) | 6 / 1 | [M39](../../specs/039-m39/plan.md) |
| [frontend/modules/tools/views/SkillsPanel.tsx](../../frontend/modules/tools/views/SkillsPanel.tsx) | 3 / 1 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [frontend/modules/tools/views/Workflow.tsx](../../frontend/modules/tools/views/Workflow.tsx) | 2 / 2 | — |

## 前端 · 传输 · 8

发起获准的请求，处理会话切换、取消和迟到回执。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/infrastructure/transport/client.ts](../../frontend/infrastructure/transport/client.ts) | 0 / 4 | — |
| [frontend/infrastructure/transport/cloud.ts](../../frontend/infrastructure/transport/cloud.ts) | 2 / 1 | [M22](../../specs/022-m22/plan.md) |
| [frontend/infrastructure/transport/connectors.ts](../../frontend/infrastructure/transport/connectors.ts) | 1 / 5 | [M37](../../specs/037-m37/plan.md) |
| [frontend/infrastructure/transport/dutyHistory.ts](../../frontend/infrastructure/transport/dutyHistory.ts) | 3 / 1 | [M5](../../specs/005-m05/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [frontend/infrastructure/transport/employees.ts](../../frontend/infrastructure/transport/employees.ts) | 4 / 3 | [M5](../../specs/005-m05/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [frontend/infrastructure/transport/execution.ts](../../frontend/infrastructure/transport/execution.ts) | 3 / 5 | [M50](../../specs/050-m50/plan.md) |
| [frontend/infrastructure/transport/http.ts](../../frontend/infrastructure/transport/http.ts) | 5 / 17 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/infrastructure/transport/models.ts](../../frontend/infrastructure/transport/models.ts) | 4 / 2 | [M30](../../specs/030-m30/plan.md)、[M80](../../specs/080-m80/plan.md) |

## 前端 · 宿主与通用逻辑 · 7

托管页面、限制转发路径，组织通用事件和演练。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/application/pipeline.ts](../../frontend/application/pipeline.ts) | 0 / 8 | — |
| [frontend/contracts/navigation.ts](../../frontend/contracts/navigation.ts) | 0 / 6 | — |
| [frontend/demos/demo.ts](../../frontend/demos/demo.ts) | 6 / 3 | — |
| [frontend/demos/fixtures.ts](../../frontend/demos/fixtures.ts) | 1 / 3 | — |
| [frontend/demos/operationsDemo.ts](../../frontend/demos/operationsDemo.ts) | 9 / 5 | — |
| [frontend/host/bridge.mjs](../../frontend/host/bridge.mjs) | 3 / 1 | — |
| [frontend/start.mjs](../../frontend/start.mjs) | 1 / 0 | — |

## 后端 · 协议 · 7

校验来源、身份、请求体、路由和响应。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/http/body.ts](../../backend/http/body.ts) | 1 / 2 | [M33](../../specs/033-m33/plan.md) |
| [backend/http/gateway.mjs](../../backend/http/gateway.mjs) | 6 / 2 | [M33](../../specs/033-m33/plan.md)、[M37](../../specs/037-m37/plan.md) |
| [backend/http/handler.mjs](../../backend/http/handler.mjs) | 9 / 1 | [M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/http/listener.mjs](../../backend/http/listener.mjs) | 4 / 1 | — |
| [backend/http/open-errors.mjs](../../backend/http/open-errors.mjs) | 0 / 2 | — |
| [backend/http/page.mjs](../../backend/http/page.mjs) | 3 / 2 | [M31](../../specs/031-m31/plan.md) |
| [backend/http/routes.mjs](../../backend/http/routes.mjs) | 2 / 2 | [M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md) |

## 后端 · 统一运行时 · 2

命令分发、执行权、版本与回执核对。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/modules/runtime/commands.ts](../../backend/modules/runtime/commands.ts) | 1 / 3 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/modules/runtime/kernel.ts](../../backend/modules/runtime/kernel.ts) | 1 / 5 | [M80](../../specs/080-m80/plan.md) |

## 后端 · 员工 · 59

成员授权、决策互斥、委派、工具、异步回执及恢复。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/modules/employees/adapters/board.mjs](../../backend/modules/employees/adapters/board.mjs) | 2 / 1 | [M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/adapters/decision-model.mjs](../../backend/modules/employees/adapters/decision-model.mjs) | 3 / 1 | [M71](../../specs/071-m71/plan.md)、[M75](../../specs/075-m75/plan.md) |
| [backend/modules/employees/adapters/employee-rows.mjs](../../backend/modules/employees/adapters/employee-rows.mjs) | 6 / 2 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/entry-index.mjs](../../backend/modules/employees/adapters/entry-index.mjs) | 2 / 3 | [M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/experience.mjs](../../backend/modules/employees/adapters/experience.mjs) | 2 / 2 | [M72](../../specs/072-m72/plan.md)、[M75](../../specs/075-m75/plan.md) |
| [backend/modules/employees/adapters/mcp.mjs](../../backend/modules/employees/adapters/mcp.mjs) | 1 / 2 | [M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/adapters/memory.mjs](../../backend/modules/employees/adapters/memory.mjs) | 2 / 2 | [M79](../../specs/079-m79/plan.md) |
| [backend/modules/employees/adapters/models.mjs](../../backend/modules/employees/adapters/models.mjs) | 2 / 1 | [M71](../../specs/071-m71/plan.md)、[M75](../../specs/075-m75/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/adapters/postgres.mjs](../../backend/modules/employees/adapters/postgres.mjs) | 3 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/review-sources.mjs](../../backend/modules/employees/adapters/review-sources.mjs) | 0 / 1 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M82](../../specs/082-m82/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/sessions.ts](../../backend/modules/employees/adapters/sessions.ts) | 1 / 2 | [M72](../../specs/072-m72/plan.md) |
| [backend/modules/employees/adapters/sqlite.mjs](../../backend/modules/employees/adapters/sqlite.mjs) | 8 / 1 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M79](../../specs/079-m79/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/work-payloads.mjs](../../backend/modules/employees/adapters/work-payloads.mjs) | 1 / 5 | [M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/adapters/work-status.mjs](../../backend/modules/employees/adapters/work-status.mjs) | 4 / 2 | [M72](../../specs/072-m72/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/application/calls.mjs](../../backend/modules/employees/application/calls.mjs) | 2 / 1 | [M68](../../specs/068-m68/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [backend/modules/employees/application/commands.mjs](../../backend/modules/employees/application/commands.mjs) | 10 / 1 | [M68](../../specs/068-m68/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M81](../../specs/081-m81/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/entry.mjs](../../backend/modules/employees/application/entry.mjs) | 8 / 2 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/application/experience-commands.mjs](../../backend/modules/employees/application/experience-commands.mjs) | 6 / 2 | [M75](../../specs/075-m75/plan.md) |
| [backend/modules/employees/application/experience-tools.mjs](../../backend/modules/employees/application/experience-tools.mjs) | 2 / 3 | [M75](../../specs/075-m75/plan.md) |
| [backend/modules/employees/application/invitation-deadlines.mjs](../../backend/modules/employees/application/invitation-deadlines.mjs) | 2 / 1 | [M82](../../specs/082-m82/plan.md) |
| [backend/modules/employees/application/invitation-journal.mjs](../../backend/modules/employees/application/invitation-journal.mjs) | 3 / 8 | [M82](../../specs/082-m82/plan.md) |
| [backend/modules/employees/application/invitations.mjs](../../backend/modules/employees/application/invitations.mjs) | 5 / 7 | [M82](../../specs/082-m82/plan.md) |
| [backend/modules/employees/application/loop-state.mjs](../../backend/modules/employees/application/loop-state.mjs) | 0 / 4 | [M69](../../specs/069-m69/plan.md)、[M74](../../specs/074-m74/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/memory-commands.mjs](../../backend/modules/employees/application/memory-commands.mjs) | 4 / 1 | [M79](../../specs/079-m79/plan.md) |
| [backend/modules/employees/application/memory-tools.mjs](../../backend/modules/employees/application/memory-tools.mjs) | 5 / 3 | [M79](../../specs/079-m79/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/application/message-links.mjs](../../backend/modules/employees/application/message-links.mjs) | 0 / 3 | [M82](../../specs/082-m82/plan.md) |
| [backend/modules/employees/application/messages.mjs](../../backend/modules/employees/application/messages.mjs) | 5 / 3 | [M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/open-work.mjs](../../backend/modules/employees/application/open-work.mjs) | 5 / 1 | [M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/plan-journal.mjs](../../backend/modules/employees/application/plan-journal.mjs) | 3 / 3 | [M72](../../specs/072-m72/plan.md)、[M74](../../specs/074-m74/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [backend/modules/employees/application/plan-work.mjs](../../backend/modules/employees/application/plan-work.mjs) | 1 / 5 | [M70](../../specs/070-m70/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/modules/employees/application/planner.mjs](../../backend/modules/employees/application/planner.mjs) | 11 / 1 | [M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/recovery.mjs](../../backend/modules/employees/application/recovery.mjs) | 15 / 2 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/application/rework-tools.mjs](../../backend/modules/employees/application/rework-tools.mjs) | 5 / 3 | [M78](../../specs/078-m78/plan.md) |
| [backend/modules/employees/application/scheduler.mjs](../../backend/modules/employees/application/scheduler.mjs) | 16 / 1 | [M68](../../specs/068-m68/plan.md)、[M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/session-commands.ts](../../backend/modules/employees/application/session-commands.ts) | 3 / 1 | [M68](../../specs/068-m68/plan.md) |
| [backend/modules/employees/application/sessions.ts](../../backend/modules/employees/application/sessions.ts) | 2 / 9 | [M68](../../specs/068-m68/plan.md)、[M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/team-discovery.mjs](../../backend/modules/employees/application/team-discovery.mjs) | 6 / 2 | [M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/employees/application/tool-directory.mjs](../../backend/modules/employees/application/tool-directory.mjs) | 1 / 1 | [M69](../../specs/069-m69/plan.md)、[M75](../../specs/075-m75/plan.md)、[M78](../../specs/078-m78/plan.md)、[M83](../../specs/083-m83/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/tools.mjs](../../backend/modules/employees/application/tools.mjs) | 4 / 1 | [M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/application/wake-clock.mjs](../../backend/modules/employees/application/wake-clock.mjs) | 0 / 1 | [M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/wake-journal.mjs](../../backend/modules/employees/application/wake-journal.mjs) | 3 / 1 | [M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/wake-queue.mjs](../../backend/modules/employees/application/wake-queue.mjs) | 3 / 3 | [M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/application/wake-tools.mjs](../../backend/modules/employees/application/wake-tools.mjs) | 5 / 3 | [M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/application/work-status.mjs](../../backend/modules/employees/application/work-status.mjs) | 3 / 1 | [M76](../../specs/076-m76/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [backend/modules/employees/domain/continuation.mjs](../../backend/modules/employees/domain/continuation.mjs) | 2 / 3 | [M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md) |
| [backend/modules/employees/domain/decision.mjs](../../backend/modules/employees/domain/decision.mjs) | 0 / 1 | [M71](../../specs/071-m71/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/domain/delivery-review.mjs](../../backend/modules/employees/domain/delivery-review.mjs) | 4 / 7 | [M78](../../specs/078-m78/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/domain/experience.mjs](../../backend/modules/employees/domain/experience.mjs) | 2 / 3 | [M75](../../specs/075-m75/plan.md) |
| [backend/modules/employees/domain/negotiation.mjs](../../backend/modules/employees/domain/negotiation.mjs) | 0 / 1 | [M71](../../specs/071-m71/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/modules/employees/domain/orders.mjs](../../backend/modules/employees/domain/orders.mjs) | 7 / 10 | [M68](../../specs/068-m68/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/domain/rehearsal.mjs](../../backend/modules/employees/domain/rehearsal.mjs) | 1 / 1 | [M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/modules/employees/domain/schema.mjs](../../backend/modules/employees/domain/schema.mjs) | 0 / 24 | [M69](../../specs/069-m69/plan.md) |
| [backend/modules/employees/domain/session.ts](../../backend/modules/employees/domain/session.ts) | 0 / 4 | [M68](../../specs/068-m68/plan.md)、[M72](../../specs/072-m72/plan.md) |
| [backend/modules/employees/domain/tool-audit.mjs](../../backend/modules/employees/domain/tool-audit.mjs) | 2 / 2 | [M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/domain/tool-contract.mjs](../../backend/modules/employees/domain/tool-contract.mjs) | 1 / 4 | [M83](../../specs/083-m83/plan.md) |
| [backend/modules/employees/domain/turns.mjs](../../backend/modules/employees/domain/turns.mjs) | 2 / 27 | [M17](../../specs/017-m17/plan.md)、[M68](../../specs/068-m68/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/modules/employees/domain/validation.ts](../../backend/modules/employees/domain/validation.ts) | 0 / 2 | [M68](../../specs/068-m68/plan.md) |
| [backend/modules/employees/domain/work-status.mjs](../../backend/modules/employees/domain/work-status.mjs) | 2 / 4 | [M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/modules/employees/runtime.mjs](../../backend/modules/employees/runtime.mjs) | 21 / 1 | [M68](../../specs/068-m68/plan.md)、[M69](../../specs/069-m69/plan.md)、[M71](../../specs/071-m71/plan.md)、[M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md) |

## 后端 · 值班 · 15

值班任务、团队、日程、计量和共用账本。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/modules/workforce/application/dispatch.mjs](../../backend/modules/workforce/application/dispatch.mjs) | 0 / 2 | [M5](../../specs/005-m05/plan.md)、[M7](../../specs/007-m07/plan.md)、[M12](../../specs/012-m12/plan.md) |
| [backend/modules/workforce/application/duty.mjs](../../backend/modules/workforce/application/duty.mjs) | 14 / 1 | [M5](../../specs/005-m05/plan.md)、[M7](../../specs/007-m07/plan.md)、[M11](../../specs/011-m11/plan.md)、[M16](../../specs/016-m16/plan.md)、[M30](../../specs/030-m30/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/modules/workforce/application/history.mjs](../../backend/modules/workforce/application/history.mjs) | 1 / 1 | [M5](../../specs/005-m05/plan.md) |
| [backend/modules/workforce/application/recurring.mjs](../../backend/modules/workforce/application/recurring.mjs) | 3 / 1 | [M81](../../specs/081-m81/plan.md) |
| [backend/modules/workforce/application/runtime.mjs](../../backend/modules/workforce/application/runtime.mjs) | 1 / 2 | [M80](../../specs/080-m80/plan.md) |
| [backend/modules/workforce/application/schedule.mjs](../../backend/modules/workforce/application/schedule.mjs) | 3 / 1 | [M12](../../specs/012-m12/plan.md)、[M35](../../specs/035-m35/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/modules/workforce/application/session-grant.mjs](../../backend/modules/workforce/application/session-grant.mjs) | 0 / 3 | — |
| [backend/modules/workforce/application/teams.mjs](../../backend/modules/workforce/application/teams.mjs) | 6 / 1 | [M29](../../specs/029-m29/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [backend/modules/workforce/application/validation.mjs](../../backend/modules/workforce/application/validation.mjs) | 3 / 4 | [M5](../../specs/005-m05/plan.md) |
| [backend/modules/workforce/application/work-status.mjs](../../backend/modules/workforce/application/work-status.mjs) | 1 / 1 | [M76](../../specs/076-m76/plan.md) |
| [backend/modules/workforce/domain/budget.mjs](../../backend/modules/workforce/domain/budget.mjs) | 0 / 2 | [M5](../../specs/005-m05/plan.md) |
| [backend/modules/workforce/persistence/ledger.mjs](../../backend/modules/workforce/persistence/ledger.mjs) | 4 / 1 | [M5](../../specs/005-m05/plan.md) |
| [backend/modules/workforce/persistence/postgres.mjs](../../backend/modules/workforce/persistence/postgres.mjs) | 0 / 3 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/modules/workforce/persistence/rows.mjs](../../backend/modules/workforce/persistence/rows.mjs) | 1 / 3 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/modules/workforce/persistence/work-status.mjs](../../backend/modules/workforce/persistence/work-status.mjs) | 1 / 1 | [M29](../../specs/029-m29/plan.md)、[M76](../../specs/076-m76/plan.md) |

## 后端 · 组织 · 28

组织权限、同步、租约、订阅和支付通知。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/modules/organization/adapters/stripe.mjs](../../backend/modules/organization/adapters/stripe.mjs) | 2 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/application/billing.mjs](../../backend/modules/organization/application/billing.mjs) | 3 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/application/collaboration.mjs](../../backend/modules/organization/application/collaboration.mjs) | 1 / 1 | [M41](../../specs/041-m41/plan.md) |
| [backend/modules/organization/application/dispatch.mjs](../../backend/modules/organization/application/dispatch.mjs) | 2 / 1 | [M60](../../specs/060-m60/plan.md) |
| [backend/modules/organization/application/enterprise.mjs](../../backend/modules/organization/application/enterprise.mjs) | 4 / 1 | [M59](../../specs/059-m59/plan.md)、[M60](../../specs/060-m60/plan.md)、[M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/application/hub.mjs](../../backend/modules/organization/application/hub.mjs) | 1 / 1 | [M22](../../specs/022-m22/plan.md) |
| [backend/modules/organization/application/jobs.mjs](../../backend/modules/organization/application/jobs.mjs) | 2 / 1 | [M40](../../specs/040-m40/plan.md) |
| [backend/modules/organization/application/membership.mjs](../../backend/modules/organization/application/membership.mjs) | 1 / 1 | [M59](../../specs/059-m59/plan.md) |
| [backend/modules/organization/application/payment-events.mjs](../../backend/modules/organization/application/payment-events.mjs) | 1 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/application/sessions.mjs](../../backend/modules/organization/application/sessions.mjs) | 1 / 1 | [M22](../../specs/022-m22/plan.md) |
| [backend/modules/organization/application/snapshots.mjs](../../backend/modules/organization/application/snapshots.mjs) | 2 / 1 | [M22](../../specs/022-m22/plan.md) |
| [backend/modules/organization/application/station.mjs](../../backend/modules/organization/application/station.mjs) | 9 / 1 | [M22](../../specs/022-m22/plan.md)、[M31](../../specs/031-m31/plan.md)、[M40](../../specs/040-m40/plan.md) |
| [backend/modules/organization/application/tenants.mjs](../../backend/modules/organization/application/tenants.mjs) | 2 / 1 | [M59](../../specs/059-m59/plan.md) |
| [backend/modules/organization/application/workers.mjs](../../backend/modules/organization/application/workers.mjs) | 3 / 1 | [M60](../../specs/060-m60/plan.md) |
| [backend/modules/organization/billing.mjs](../../backend/modules/organization/billing.mjs) | 4 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/domain/billing.mjs](../../backend/modules/organization/domain/billing.mjs) | 0 / 4 | — |
| [backend/modules/organization/domain/cloud.mjs](../../backend/modules/organization/domain/cloud.mjs) | 0 / 5 | — |
| [backend/modules/organization/domain/dispatch.mjs](../../backend/modules/organization/domain/dispatch.mjs) | 0 / 2 | [M60](../../specs/060-m60/plan.md) |
| [backend/modules/organization/domain/membership.mjs](../../backend/modules/organization/domain/membership.mjs) | 0 / 3 | [M59](../../specs/059-m59/plan.md) |
| [backend/modules/organization/domain/snapshot.mjs](../../backend/modules/organization/domain/snapshot.mjs) | 1 / 1 | — |
| [backend/modules/organization/persistence/ledger-store.mjs](../../backend/modules/organization/persistence/ledger-store.mjs) | 1 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/modules/organization/persistence/membership-store.mjs](../../backend/modules/organization/persistence/membership-store.mjs) | 1 / 1 | [M59](../../specs/059-m59/plan.md) |
| [backend/modules/organization/persistence/queue-store.mjs](../../backend/modules/organization/persistence/queue-store.mjs) | 1 / 1 | [M60](../../specs/060-m60/plan.md) |
| [backend/modules/organization/persistence/schema.mjs](../../backend/modules/organization/persistence/schema.mjs) | 0 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/modules/organization/persistence/session-store.mjs](../../backend/modules/organization/persistence/session-store.mjs) | 1 / 1 | — |
| [backend/modules/organization/persistence/snapshot-store.mjs](../../backend/modules/organization/persistence/snapshot-store.mjs) | 2 / 1 | [M22](../../specs/022-m22/plan.md) |
| [backend/modules/organization/persistence/station.mjs](../../backend/modules/organization/persistence/station.mjs) | 2 / 1 | [M59](../../specs/059-m59/plan.md) |
| [backend/modules/organization/persistence/transaction.mjs](../../backend/modules/organization/persistence/transaction.mjs) | 0 / 8 | — |

## 后端 · 工具 · 12

连接器、桌面、工作区、浏览器和运行环境。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/modules/tools/browser.mjs](../../backend/modules/tools/browser.mjs) | 1 / 2 | [M49](../../specs/049-m49/plan.md) |
| [backend/modules/tools/delivery.mjs](../../backend/modules/tools/delivery.mjs) | 0 / 1 | [M37](../../specs/037-m37/plan.md) |
| [backend/modules/tools/desktop.mjs](../../backend/modules/tools/desktop.mjs) | 1 / 1 | [M58](../../specs/058-m58/plan.md) |
| [backend/modules/tools/embeddings.mjs](../../backend/modules/tools/embeddings.mjs) | 1 / 1 | [M38](../../specs/038-m38/plan.md) |
| [backend/modules/tools/local-adapters.mjs](../../backend/modules/tools/local-adapters.mjs) | 0 / 4 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M79.5](../../specs/079-m79.5/plan.md) |
| [backend/modules/tools/recipes.mjs](../../backend/modules/tools/recipes.mjs) | 0 / 1 | [M44](../../specs/044-m44/plan.md) |
| [backend/modules/tools/registry.mjs](../../backend/modules/tools/registry.mjs) | 3 / 2 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/modules/tools/research.mjs](../../backend/modules/tools/research.mjs) | 0 / 1 | [M36](../../specs/036-m36/plan.md) |
| [backend/modules/tools/runtime.mjs](../../backend/modules/tools/runtime.mjs) | 0 / 1 | [M44](../../specs/044-m44/plan.md) |
| [backend/modules/tools/window.mjs](../../backend/modules/tools/window.mjs) | 1 / 1 | [M49](../../specs/049-m49/plan.md) |
| [backend/modules/tools/workspace-store.mjs](../../backend/modules/tools/workspace-store.mjs) | 1 / 1 | [M50](../../specs/050-m50/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/modules/tools/workspace.mjs](../../backend/modules/tools/workspace.mjs) | 1 / 1 | [M50](../../specs/050-m50/plan.md) |

## 后端 · 存储和资源接口 · 7

数据库连接、版本、调度队列、检索与临时对象。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/infrastructure/ports/contract.mjs](../../backend/infrastructure/ports/contract.mjs) | 0 / 2 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/infrastructure/ports/in-process.mjs](../../backend/infrastructure/ports/in-process.mjs) | 1 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/infrastructure/ports/index.mjs](../../backend/infrastructure/ports/index.mjs) | 2 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/infrastructure/storage/config.mjs](../../backend/infrastructure/storage/config.mjs) | 0 / 2 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/infrastructure/storage/database.mjs](../../backend/infrastructure/storage/database.mjs) | 0 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/infrastructure/storage/postgres.mjs](../../backend/infrastructure/storage/postgres.mjs) | 1 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/infrastructure/storage/sqlite-version.mjs](../../backend/infrastructure/storage/sqlite-version.mjs) | 0 / 3 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md) |

## 后端 · 启动与用例装配 · 15

资源生命周期、用例分派及模型适配。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/application/actions.mjs](../../backend/application/actions.mjs) | 13 / 1 | [M80](../../specs/080-m80/plan.md) |
| [backend/application/generation.mjs](../../backend/application/generation.mjs) | 4 / 6 | [M33](../../specs/033-m33/plan.md) |
| [backend/application/model-provider.ts](../../backend/application/model-provider.ts) | 0 / 3 | [M33](../../specs/033-m33/plan.md) |
| [backend/application/open-work.mjs](../../backend/application/open-work.mjs) | 4 / 3 | [M86](../../specs/086-m86/plan.md) |
| [backend/bootstrap/handler.mjs](../../backend/bootstrap/handler.mjs) | 2 / 1 | — |
| [backend/bootstrap/postgres-services.mjs](../../backend/bootstrap/postgres-services.mjs) | 2 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/bootstrap/service-worker.mjs](../../backend/bootstrap/service-worker.mjs) | 3 / 0 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/bootstrap/services.mjs](../../backend/bootstrap/services.mjs) | 9 / 1 | [M72](../../specs/072-m72/plan.md)、[M79.5](../../specs/079-m79.5/plan.md)、[M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/bootstrap/station-settings.mjs](../../backend/bootstrap/station-settings.mjs) | 1 / 1 | [M31](../../specs/031-m31/plan.md) |
| [backend/bootstrap/wiring.mjs](../../backend/bootstrap/wiring.mjs) | 6 / 2 | [M79.5](../../specs/079-m79.5/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/providers/chat-completions.ts](../../backend/providers/chat-completions.ts) | 2 / 1 | [M33](../../specs/033-m33/plan.md) |
| [backend/providers/model-routes.ts](../../backend/providers/model-routes.ts) | 1 / 7 | [M33](../../specs/033-m33/plan.md) |
| [backend/providers/response.ts](../../backend/providers/response.ts) | 1 / 5 | [M33](../../specs/033-m33/plan.md) |
| [backend/providers/settings.ts](../../backend/providers/settings.ts) | 1 / 3 | [M33](../../specs/033-m33/plan.md) |
| [backend/start.mjs](../../backend/start.mjs) | 3 / 0 | [M72](../../specs/072-m72/plan.md) |

## 共享 · 契约 · 12

路径、公开会话、材料、运行记录与引用。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/contracts/agent-runtime.ts](../../shared/contracts/agent-runtime.ts) | 0 / 5 | [M80](../../specs/080-m80/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [shared/contracts/api.mjs](../../shared/contracts/api.mjs) | 0 / 5 | [M86](../../specs/086-m86/plan.md) |
| [shared/contracts/bytes.ts](../../shared/contracts/bytes.ts) | 0 / 10 | [M33](../../specs/033-m33/plan.md) |
| [shared/contracts/experience.mjs](../../shared/contracts/experience.mjs) | 0 / 5 | [M75](../../specs/075-m75/plan.md) |
| [shared/contracts/handoff.ts](../../shared/contracts/handoff.ts) | 0 / 11 | [M50](../../specs/050-m50/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [shared/contracts/memory.mjs](../../shared/contracts/memory.mjs) | 0 / 7 | [M79](../../specs/079-m79/plan.md) |
| [shared/contracts/runtime/contracts.ts](../../shared/contracts/runtime/contracts.ts) | 5 / 7 | — |
| [shared/contracts/runtime/references.ts](../../shared/contracts/runtime/references.ts) | 3 / 4 | — |
| [shared/contracts/runtime/step-driver.ts](../../shared/contracts/runtime/step-driver.ts) | 0 / 2 | [M2](../../specs/002-m02/plan.md)、[M6](../../specs/006-m06/plan.md)、[M7](../../specs/007-m07/plan.md)、[M8](../../specs/008-m08/plan.md) |
| [shared/contracts/session.mjs](../../shared/contracts/session.mjs) | 0 / 2 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [shared/contracts/work-order.mjs](../../shared/contracts/work-order.mjs) | 0 / 8 | [M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md) |
| [shared/contracts/work-status.mjs](../../shared/contracts/work-status.mjs) | 0 / 11 | [M76](../../specs/076-m76/plan.md)、[M81](../../specs/081-m81/plan.md) |

## 共享 · 业务规则 · 52

状态转换、约束、输入校验和可注入的决策逻辑。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/domain/collaboration/access.ts](../../shared/domain/collaboration/access.ts) | 3 / 1 | [M13](../../specs/013-m13/plan.md) |
| [shared/domain/collaboration/meetings.ts](../../shared/domain/collaboration/meetings.ts) | 9 / 5 | [M16](../../specs/016-m16/plan.md) |
| [shared/domain/collaboration/partnerships.ts](../../shared/domain/collaboration/partnerships.ts) | 7 / 4 | [M23](../../specs/023-m23/plan.md) |
| [shared/domain/collaboration/project.ts](../../shared/domain/collaboration/project.ts) | 6 / 41 | [M3](../../specs/003-m03/plan.md) |
| [shared/domain/collaboration/teamwork.ts](../../shared/domain/collaboration/teamwork.ts) | 11 / 10 | [M13](../../specs/013-m13/plan.md)、[M26](../../specs/026-m26/plan.md) |
| [shared/domain/employees/agent.ts](../../shared/domain/employees/agent.ts) | 3 / 58 | [M8](../../specs/008-m08/plan.md)、[M15](../../specs/015-m15/plan.md)、[M16](../../specs/016-m16/plan.md)、[M48](../../specs/048-m48/plan.md) |
| [shared/domain/employees/decide.ts](../../shared/domain/employees/decide.ts) | 6 / 2 | [M8](../../specs/008-m08/plan.md) |
| [shared/domain/employees/models.ts](../../shared/domain/employees/models.ts) | 3 / 3 | [M33](../../specs/033-m33/plan.md) |
| [shared/domain/employees/operations.ts](../../shared/domain/employees/operations.ts) | 7 / 6 | [M12](../../specs/012-m12/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [shared/domain/employees/pi.ts](../../shared/domain/employees/pi.ts) | 9 / 6 | [M2](../../specs/002-m02/plan.md)、[M6](../../specs/006-m06/plan.md)、[M7](../../specs/007-m07/plan.md)、[M8](../../specs/008-m08/plan.md)、[M30](../../specs/030-m30/plan.md)、[M57](../../specs/057-m57/plan.md) |
| [shared/domain/employees/plan.ts](../../shared/domain/employees/plan.ts) | 3 / 16 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/employees/runMission.ts](../../shared/domain/employees/runMission.ts) | 4 / 3 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/employees/scheduling.ts](../../shared/domain/employees/scheduling.ts) | 12 / 3 | [M35](../../specs/035-m35/plan.md) |
| [shared/domain/employees/supervision.ts](../../shared/domain/employees/supervision.ts) | 4 / 14 | [M11](../../specs/011-m11/plan.md)、[M13](../../specs/013-m13/plan.md) |
| [shared/domain/knowledge/audit.ts](../../shared/domain/knowledge/audit.ts) | 3 / 9 | [M6](../../specs/006-m06/plan.md) |
| [shared/domain/knowledge/learning.ts](../../shared/domain/knowledge/learning.ts) | 4 / 5 | [M46](../../specs/046-m46/plan.md) |
| [shared/domain/knowledge/library.ts](../../shared/domain/knowledge/library.ts) | 3 / 8 | [M15](../../specs/015-m15/plan.md)、[M38](../../specs/038-m38/plan.md)、[M54](../../specs/054-m54/plan.md) |
| [shared/domain/knowledge/memory.ts](../../shared/domain/knowledge/memory.ts) | 3 / 5 | [M34](../../specs/034-m34/plan.md) |
| [shared/domain/office/expansion.ts](../../shared/domain/office/expansion.ts) | 2 / 7 | [M21](../../specs/021-m21/plan.md) |
| [shared/domain/office/identity.ts](../../shared/domain/office/identity.ts) | 2 / 4 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/industries.ts](../../shared/domain/office/industries.ts) | 4 / 9 | [M25](../../specs/025-m25/plan.md) |
| [shared/domain/office/journal.ts](../../shared/domain/office/journal.ts) | 1 / 76 | — |
| [shared/domain/office/layout.ts](../../shared/domain/office/layout.ts) | 3 / 14 | [M10](../../specs/010-m10/plan.md)、[M17](../../specs/017-m17/plan.md) |
| [shared/domain/office/model.ts](../../shared/domain/office/model.ts) | 30 / 128 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/people.ts](../../shared/domain/office/people.ts) | 2 / 52 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/office/rooms.ts](../../shared/domain/office/rooms.ts) | 1 / 7 | [M9](../../specs/009-m09/plan.md) |
| [shared/domain/office/sessions.ts](../../shared/domain/office/sessions.ts) | 2 / 9 | — |
| [shared/domain/office/snapshot.ts](../../shared/domain/office/snapshot.ts) | 30 / 1 | [M28](../../specs/028-m28/plan.md) |
| [shared/domain/office/social.ts](../../shared/domain/office/social.ts) | 4 / 5 | [M20](../../specs/020-m20/plan.md) |
| [shared/domain/office/talent.ts](../../shared/domain/office/talent.ts) | 9 / 7 | [M17](../../specs/017-m17/plan.md)、[M24](../../specs/024-m24/plan.md)、[M34](../../specs/034-m34/plan.md) |
| [shared/domain/office/tasks.ts](../../shared/domain/office/tasks.ts) | 4 / 3 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/organization/finance.ts](../../shared/domain/organization/finance.ts) | 3 / 11 | [M19](../../specs/019-m19/plan.md)、[M24](../../specs/024-m24/plan.md) |
| [shared/domain/organization/marketplace.ts](../../shared/domain/organization/marketplace.ts) | 6 / 3 | [M24](../../specs/024-m24/plan.md) |
| [shared/domain/platform/backgroundTeams.ts](../../shared/domain/platform/backgroundTeams.ts) | 7 / 6 | [M13](../../specs/013-m13/plan.md)、[M27](../../specs/027-m27/plan.md)、[M29](../../specs/029-m29/plan.md)、[M35](../../specs/035-m35/plan.md) |
| [shared/domain/platform/brief.ts](../../shared/domain/platform/brief.ts) | 2 / 16 | [M43](../../specs/043-m43/plan.md) |
| [shared/domain/platform/persistentWorkspace-store.ts](../../shared/domain/platform/persistentWorkspace-store.ts) | 2 / 3 | [M50](../../specs/050-m50/plan.md) |
| [shared/domain/platform/work.ts](../../shared/domain/platform/work.ts) | 2 / 42 | [M2](../../specs/002-m02/plan.md) |
| [shared/domain/projects/deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) | 2 / 17 | [M63](../../specs/063-m63/plan.md)、[M64](../../specs/064-m64/plan.md)、[M65](../../specs/065-m65/plan.md)、[M67](../../specs/067-m67/plan.md) |
| [shared/domain/projects/desktop.ts](../../shared/domain/projects/desktop.ts) | 2 / 0 | — |
| [shared/domain/projects/desktopActions.ts](../../shared/domain/projects/desktopActions.ts) | 2 / 2 | [M58](../../specs/058-m58/plan.md)、[M66](../../specs/066-m66/plan.md) |
| [shared/domain/projects/diff.ts](../../shared/domain/projects/diff.ts) | 0 / 4 | [M4](../../specs/004-m04/plan.md)、[M65](../../specs/065-m65/plan.md) |
| [shared/domain/projects/documents.ts](../../shared/domain/projects/documents.ts) | 3 / 12 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/projects/documentsWrite.ts](../../shared/domain/projects/documentsWrite.ts) | 1 / 3 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/projects/launch.ts](../../shared/domain/projects/launch.ts) | 0 / 4 | — |
| [shared/domain/projects/procedures.ts](../../shared/domain/projects/procedures.ts) | 6 / 7 | [M27](../../specs/027-m27/plan.md) |
| [shared/domain/projects/retrospective.ts](../../shared/domain/projects/retrospective.ts) | 6 / 4 | [M26](../../specs/026-m26/plan.md)、[M34](../../specs/034-m34/plan.md) |
| [shared/domain/projects/review.ts](../../shared/domain/projects/review.ts) | 4 / 21 | [M4](../../specs/004-m04/plan.md)、[M18](../../specs/018-m18/plan.md)、[M26](../../specs/026-m26/plan.md) |
| [shared/domain/projects/tabular.ts](../../shared/domain/projects/tabular.ts) | 1 / 2 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/quality/modelCheck.ts](../../shared/domain/quality/modelCheck.ts) | 5 / 3 | [M30](../../specs/030-m30/plan.md) |
| [shared/domain/tools/recipe.ts](../../shared/domain/tools/recipe.ts) | 1 / 3 | [M44](../../specs/044-m44/plan.md) |
| [shared/domain/tools/runtime.ts](../../shared/domain/tools/runtime.ts) | 1 / 2 | [M44](../../specs/044-m44/plan.md) |
| [shared/domain/tools/skills.ts](../../shared/domain/tools/skills.ts) | 4 / 10 | [M14](../../specs/014-m14/plan.md)、[M24](../../specs/024-m24/plan.md)、[M83](../../specs/083-m83/plan.md) |

## 共享 · 执行 · 4

组合规则、交接、回执和任务执行。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/application/dispatch.ts](../../shared/application/dispatch.ts) | 9 / 4 | [M4](../../specs/004-m04/plan.md)、[M5](../../specs/005-m05/plan.md) |
| [shared/application/duty.ts](../../shared/application/duty.ts) | 9 / 8 | [M5](../../specs/005-m05/plan.md)、[M12](../../specs/012-m12/plan.md)、[M19](../../specs/019-m19/plan.md)、[M29](../../specs/029-m29/plan.md)、[M57](../../specs/057-m57/plan.md) |
| [shared/application/execution.ts](../../shared/application/execution.ts) | 15 / 4 | [M5](../../specs/005-m05/plan.md) |
| [shared/application/runDelegation.ts](../../shared/application/runDelegation.ts) | 8 / 1 | [M11](../../specs/011-m11/plan.md) |

## 共享 · 框架适配 · 1

转换框架事件、工具回执与取消，保留平台的授权和步骤边界。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/adapters/pi.ts](../../shared/adapters/pi.ts) | 3 / 1 | [M2](../../specs/002-m02/plan.md)、[M6](../../specs/006-m06/plan.md)、[M7](../../specs/007-m07/plan.md)、[M8](../../specs/008-m08/plan.md) |

## 共享 · SDK 与样例 · 2

插件格式与演练数据。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/fixtures/browser-site.mjs](../../shared/fixtures/browser-site.mjs) | 0 / 2 | — |
| [shared/plugins/m55-sdk.mjs](../../shared/plugins/m55-sdk.mjs) | 0 / 2 | [M55](../../specs/055-m55/plan.md)、[M69](../../specs/069-m69/plan.md) |

## 开放平台 · 客户端 · 1

封装 v1 请求、订阅、中止和错误，与平台内部模块隔离。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [sdk/consors.mjs](../../sdk/consors.mjs) | 0 / 1 | [M86](../../specs/086-m86/plan.md) |

## 开放平台 · 独立示例 · 1

从应用侧调用 SDK，展示人工确认和单项观察。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [examples/open-work.mjs](../../examples/open-work.mjs) | 1 / 0 | [M86](../../specs/086-m86/plan.md) |
