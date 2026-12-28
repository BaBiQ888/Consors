<!-- 由 npm run architecture 生成 -->

# 业务分层与依赖索引

[架构决策](../architecture.md) · [设计总表](../../specs/README.md)

共 768 个源文件。表中的依赖包含静态导入、明确路径的动态导入和类型引用。当前端或服务注入函数、通过网络通信、收发事件时，请同时看模块设计。点击文件可进源码，使用 npm run impact -- 跟随文件路径查受影响的设计和回归。

## 前端 · 应用外壳 · 70

组装页面、路由、公司切换、提交失败后的恢复。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/app/OfficeShell.tsx](../../frontend/app/OfficeShell.tsx) | 20 / 1 | [M1](../../specs/001-m01/plan.md)、[M76](../../specs/076-m76/plan.md)、[M110](../../specs/110-m110/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/app/Operations.tsx](../../frontend/app/Operations.tsx) | 17 / 1 | [M44](../../specs/044-m44/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/app/application/backupActions.ts](../../frontend/app/application/backupActions.ts) | 3 / 1 | — |
| [frontend/app/application/employeeActions.ts](../../frontend/app/application/employeeActions.ts) | 8 / 1 | — |
| [frontend/app/application/formCommands.ts](../../frontend/app/application/formCommands.ts) | 9 / 2 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/application/projectActions.ts](../../frontend/app/application/projectActions.ts) | 6 / 1 | — |
| [frontend/app/application/routes.ts](../../frontend/app/application/routes.ts) | 0 / 6 | — |
| [frontend/app/application/transactions.ts](../../frontend/app/application/transactions.ts) | 2 / 2 | — |
| [frontend/app/hooks/useAssignments.ts](../../frontend/app/hooks/useAssignments.ts) | 11 / 5 | — |
| [frontend/app/hooks/useCompanies.ts](../../frontend/app/hooks/useCompanies.ts) | 7 / 4 | [M3](../../specs/003-m03/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [frontend/app/hooks/useCompanySurface.ts](../../frontend/app/hooks/useCompanySurface.ts) | 0 / 8 | [M110](../../specs/110-m110/plan.md) |
| [frontend/app/hooks/useDeskScreens.ts](../../frontend/app/hooks/useDeskScreens.ts) | 6 / 1 | [M76](../../specs/076-m76/plan.md) |
| [frontend/app/hooks/useDesktopNavigation.ts](../../frontend/app/hooks/useDesktopNavigation.ts) | 3 / 1 | [M113](../../specs/113-m113/plan.md) |
| [frontend/app/hooks/useFloors.ts](../../frontend/app/hooks/useFloors.ts) | 5 / 1 | [M21](../../specs/021-m21/plan.md) |
| [frontend/app/hooks/useForms.ts](../../frontend/app/hooks/useForms.ts) | 10 / 1 | — |
| [frontend/app/hooks/useLayout.ts](../../frontend/app/hooks/useLayout.ts) | 5 / 5 | [M10](../../specs/010-m10/plan.md) |
| [frontend/app/hooks/useNavigation.ts](../../frontend/app/hooks/useNavigation.ts) | 4 / 12 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/hooks/useOfficeInteraction.ts](../../frontend/app/hooks/useOfficeInteraction.ts) | 7 / 1 | [M1](../../specs/001-m01/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/hooks/useOverview.ts](../../frontend/app/hooks/useOverview.ts) | 8 / 6 | [M20](../../specs/020-m20/plan.md) |
| [frontend/app/hooks/useScene.ts](../../frontend/app/hooks/useScene.ts) | 16 / 2 | [M1](../../specs/001-m01/plan.md)、[M9](../../specs/009-m09/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/hooks/useSession.ts](../../frontend/app/hooks/useSession.ts) | 10 / 13 | — |
| [frontend/app/hooks/useShell.ts](../../frontend/app/hooks/useShell.ts) | 17 / 31 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/main.tsx](../../frontend/app/main.tsx) | 2 / 0 | [M28](../../specs/028-m28/plan.md)、[M111](../../specs/111-m111/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/app/views/ActiveDialog.tsx](../../frontend/app/views/ActiveDialog.tsx) | 6 / 1 | — |
| [frontend/app/views/AdvancedMenu.tsx](../../frontend/app/views/AdvancedMenu.tsx) | 2 / 1 | — |
| [frontend/app/views/CompaniesPage.tsx](../../frontend/app/views/CompaniesPage.tsx) | 4 / 1 | [M112](../../specs/112-m112/plan.md) |
| [frontend/app/views/CompanyHome.tsx](../../frontend/app/views/CompanyHome.tsx) | 10 / 2 | [M109](../../specs/109-m109/plan.md)、[M110](../../specs/110-m110/plan.md) |
| [frontend/app/views/CompanyResults.tsx](../../frontend/app/views/CompanyResults.tsx) | 3 / 1 | [M110](../../specs/110-m110/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/app/views/Dashboard.tsx](../../frontend/app/views/Dashboard.tsx) | 9 / 1 | — |
| [frontend/app/views/DeskReportView.tsx](../../frontend/app/views/DeskReportView.tsx) | 4 / 1 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/views/DesktopStorage.tsx](../../frontend/app/views/DesktopStorage.tsx) | 2 / 1 | [M112](../../specs/112-m112/plan.md) |
| [frontend/app/views/EmployeeDialog.tsx](../../frontend/app/views/EmployeeDialog.tsx) | 5 / 1 | — |
| [frontend/app/views/EmployeePage.tsx](../../frontend/app/views/EmployeePage.tsx) | 17 / 1 | [M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/FaceConversation.tsx](../../frontend/app/views/FaceConversation.tsx) | 2 / 1 | [M68](../../specs/068-m68/plan.md) |
| [frontend/app/views/HeadActions.tsx](../../frontend/app/views/HeadActions.tsx) | 5 / 1 | [M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/HeadPanels.tsx](../../frontend/app/views/HeadPanels.tsx) | 9 / 1 | [M1](../../specs/001-m01/plan.md)、[M9](../../specs/009-m09/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/LayoutPage.tsx](../../frontend/app/views/LayoutPage.tsx) | 8 / 1 | [M10](../../specs/010-m10/plan.md) |
| [frontend/app/views/LayoutToolbar.tsx](../../frontend/app/views/LayoutToolbar.tsx) | 1 / 1 | — |
| [frontend/app/views/ManagerPanel.tsx](../../frontend/app/views/ManagerPanel.tsx) | 6 / 1 | [M9](../../specs/009-m09/plan.md)、[M88](../../specs/088-m88/plan.md)、[M110](../../specs/110-m110/plan.md) |
| [frontend/app/views/MeetingPage.tsx](../../frontend/app/views/MeetingPage.tsx) | 5 / 2 | [M3](../../specs/003-m03/plan.md)、[M16](../../specs/016-m16/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/NavigationBar.tsx](../../frontend/app/views/NavigationBar.tsx) | 2 / 2 | — |
| [frontend/app/views/OfficeForm.tsx](../../frontend/app/views/OfficeForm.tsx) | 11 / 2 | [M1](../../specs/001-m01/plan.md)、[M25](../../specs/025-m25/plan.md) |
| [frontend/app/views/OfficeHelp.tsx](../../frontend/app/views/OfficeHelp.tsx) | 1 / 1 | — |
| [frontend/app/views/OfficeNote.tsx](../../frontend/app/views/OfficeNote.tsx) | 12 / 2 | [M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/OfficeStage.tsx](../../frontend/app/views/OfficeStage.tsx) | 11 / 1 | [M1](../../specs/001-m01/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/app/views/PatrolControls.tsx](../../frontend/app/views/PatrolControls.tsx) | 4 / 1 | [M1](../../specs/001-m01/plan.md) |
| [frontend/app/views/ProjectDialog.tsx](../../frontend/app/views/ProjectDialog.tsx) | 4 / 1 | — |
| [frontend/app/views/ProjectsPage.tsx](../../frontend/app/views/ProjectsPage.tsx) | 9 / 1 | — |
| [frontend/app/views/Rows.tsx](../../frontend/app/views/Rows.tsx) | 6 / 6 | — |
| [frontend/app/views/SideActions.tsx](../../frontend/app/views/SideActions.tsx) | 2 / 2 | — |
| [frontend/app/views/SidePanel.tsx](../../frontend/app/views/SidePanel.tsx) | 13 / 1 | — |
| [frontend/app/views/TaskPage.tsx](../../frontend/app/views/TaskPage.tsx) | 4 / 2 | [M88](../../specs/088-m88/plan.md) |
| [frontend/app/views/TeamPage.tsx](../../frontend/app/views/TeamPage.tsx) | 6 / 1 | — |
| [frontend/app/views/TopBar.tsx](../../frontend/app/views/TopBar.tsx) | 6 / 1 | — |
| [frontend/app/views/VersionDialog.tsx](../../frontend/app/views/VersionDialog.tsx) | 3 / 1 | — |
| [frontend/app/views/display.tsx](../../frontend/app/views/display.tsx) | 1 / 14 | — |
| [frontend/app/workbench/Connections.tsx](../../frontend/app/workbench/Connections.tsx) | 2 / 1 | — |
| [frontend/app/workbench/LocalWork.tsx](../../frontend/app/workbench/LocalWork.tsx) | 3 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/app/workbench/ModuleMenu.tsx](../../frontend/app/workbench/ModuleMenu.tsx) | 2 / 1 | [M12](../../specs/012-m12/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [frontend/app/workbench/Panel.tsx](../../frontend/app/workbench/Panel.tsx) | 4 / 1 | — |
| [frontend/app/workbench/PanelExtras.tsx](../../frontend/app/workbench/PanelExtras.tsx) | 4 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/app/workbench/WorkEntryProvider.tsx](../../frontend/app/workbench/WorkEntryProvider.tsx) | 2 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/app/workbench/WorkbenchHome.tsx](../../frontend/app/workbench/WorkbenchHome.tsx) | 8 / 1 | [M88](../../specs/088-m88/plan.md) |
| [frontend/app/workbench/bindings.ts](../../frontend/app/workbench/bindings.ts) | 9 / 1 | [M23](../../specs/023-m23/plan.md) |
| [frontend/app/workbench/contracts.ts](../../frontend/app/workbench/contracts.ts) | 1 / 7 | — |
| [frontend/app/workbench/destinations.ts](../../frontend/app/workbench/destinations.ts) | 1 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/app/workbench/navigation.ts](../../frontend/app/workbench/navigation.ts) | 1 / 1 | [M68](../../specs/068-m68/plan.md) |
| [frontend/app/workbench/portfolio.ts](../../frontend/app/workbench/portfolio.ts) | 2 / 1 | — |
| [frontend/app/workbench/registry.ts](../../frontend/app/workbench/registry.ts) | 57 / 4 | [M44](../../specs/044-m44/plan.md)、[M110](../../specs/110-m110/plan.md) |
| [frontend/app/workbench/useWorkbench.ts](../../frontend/app/workbench/useWorkbench.ts) | 7 / 2 | — |

## 前端 · 业务模块 · 327

办公室、员工、协作、项目、平台、知识、工具、组织和质量。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/modules/collaboration/application/collaboration.ts](../../frontend/modules/collaboration/application/collaboration.ts) | 2 / 2 | [M41](../../specs/041-m41/plan.md) |
| [frontend/modules/collaboration/application/entryNotes.ts](../../frontend/modules/collaboration/application/entryNotes.ts) | 6 / 3 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/collaboration/application/inbox.ts](../../frontend/modules/collaboration/application/inbox.ts) | 3 / 5 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/application/negotiation.ts](../../frontend/modules/collaboration/application/negotiation.ts) | 9 / 2 | [M51](../../specs/051-m51/plan.md) |
| [frontend/modules/collaboration/application/team.ts](../../frontend/modules/collaboration/application/team.ts) | 8 / 4 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/collaboration/views/CollaborationPanel.tsx](../../frontend/modules/collaboration/views/CollaborationPanel.tsx) | 3 / 1 | [M41](../../specs/041-m41/plan.md) |
| [frontend/modules/collaboration/views/InboxBell.tsx](../../frontend/modules/collaboration/views/InboxBell.tsx) | 4 / 5 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/views/InboxPanel.tsx](../../frontend/modules/collaboration/views/InboxPanel.tsx) | 5 / 1 | [M42](../../specs/042-m42/plan.md) |
| [frontend/modules/collaboration/views/Meeting.tsx](../../frontend/modules/collaboration/views/Meeting.tsx) | 14 / 4 | [M3](../../specs/003-m03/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/collaboration/views/MeetingsPanel.tsx](../../frontend/modules/collaboration/views/MeetingsPanel.tsx) | 15 / 1 | [M16](../../specs/016-m16/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/collaboration/views/NegotiationPanel.tsx](../../frontend/modules/collaboration/views/NegotiationPanel.tsx) | 7 / 1 | [M51](../../specs/051-m51/plan.md) |
| [frontend/modules/collaboration/views/PartnershipsPanel.tsx](../../frontend/modules/collaboration/views/PartnershipsPanel.tsx) | 6 / 1 | [M23](../../specs/023-m23/plan.md) |
| [frontend/modules/collaboration/views/TeamworkPanel.tsx](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) | 16 / 1 | [M13](../../specs/013-m13/plan.md)、[M25](../../specs/025-m25/plan.md)、[M27](../../specs/027-m27/plan.md)、[M29](../../specs/029-m29/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/application/assignment.ts](../../frontend/modules/employees/application/assignment.ts) | 2 / 2 | [M2](../../specs/002-m02/plan.md) |
| [frontend/modules/employees/application/business/analysis.ts](../../frontend/modules/employees/application/business/analysis.ts) | 8 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/browsing.ts](../../frontend/modules/employees/application/business/browsing.ts) | 7 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/browsingStatic.ts](../../frontend/modules/employees/application/business/browsingStatic.ts) | 7 / 1 | — |
| [frontend/modules/employees/application/business/connections.ts](../../frontend/modules/employees/application/business/connections.ts) | 11 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/contracts.ts](../../frontend/modules/employees/application/business/contracts.ts) | 5 / 33 | [M110](../../specs/110-m110/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/application/business/fileDesktop.ts](../../frontend/modules/employees/application/business/fileDesktop.ts) | 8 / 1 | — |
| [frontend/modules/employees/application/business/fileWorkspace.ts](../../frontend/modules/employees/application/business/fileWorkspace.ts) | 10 / 1 | — |
| [frontend/modules/employees/application/business/files.ts](../../frontend/modules/employees/application/business/files.ts) | 3 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/index.ts](../../frontend/modules/employees/application/business/index.ts) | 13 / 0 | [M101](../../specs/101-m101/plan.md)、[M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/management.ts](../../frontend/modules/employees/application/business/management.ts) | 22 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/orgCloud.ts](../../frontend/modules/employees/application/business/orgCloud.ts) | 8 / 3 | [M22](../../specs/022-m22/plan.md) |
| [frontend/modules/employees/application/business/orgCollaboration.ts](../../frontend/modules/employees/application/business/orgCollaboration.ts) | 7 / 1 | [M41](../../specs/041-m41/plan.md) |
| [frontend/modules/employees/application/business/orgDevices.ts](../../frontend/modules/employees/application/business/orgDevices.ts) | 4 / 1 | — |
| [frontend/modules/employees/application/business/orgEnterprise.ts](../../frontend/modules/employees/application/business/orgEnterprise.ts) | 12 / 1 | [M59](../../specs/059-m59/plan.md) |
| [frontend/modules/employees/application/business/orgOffice.ts](../../frontend/modules/employees/application/business/orgOffice.ts) | 16 / 1 | — |
| [frontend/modules/employees/application/business/orgPartnership.ts](../../frontend/modules/employees/application/business/orgPartnership.ts) | 10 / 1 | — |
| [frontend/modules/employees/application/business/orgSupport.ts](../../frontend/modules/employees/application/business/orgSupport.ts) | 5 / 12 | — |
| [frontend/modules/employees/application/business/organization.ts](../../frontend/modules/employees/application/business/organization.ts) | 8 / 1 | [M62](../../specs/062-m62/plan.md)、[M110](../../specs/110-m110/plan.md)、[M111](../../specs/111-m111/plan.md) |
| [frontend/modules/employees/application/business/projectDocuments.ts](../../frontend/modules/employees/application/business/projectDocuments.ts) | 12 / 1 | — |
| [frontend/modules/employees/application/business/projectMedia.ts](../../frontend/modules/employees/application/business/projectMedia.ts) | 3 / 1 | — |
| [frontend/modules/employees/application/business/projectPlanning.ts](../../frontend/modules/employees/application/business/projectPlanning.ts) | 13 / 1 | — |
| [frontend/modules/employees/application/business/projectProcedures.ts](../../frontend/modules/employees/application/business/projectProcedures.ts) | 9 / 1 | — |
| [frontend/modules/employees/application/business/projectQuality.ts](../../frontend/modules/employees/application/business/projectQuality.ts) | 12 / 1 | — |
| [frontend/modules/employees/application/business/projectSupport.ts](../../frontend/modules/employees/application/business/projectSupport.ts) | 2 / 22 | — |
| [frontend/modules/employees/application/business/projectWorkflow.ts](../../frontend/modules/employees/application/business/projectWorkflow.ts) | 6 / 1 | — |
| [frontend/modules/employees/application/business/projects.ts](../../frontend/modules/employees/application/business/projects.ts) | 6 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/resourceBooks.ts](../../frontend/modules/employees/application/business/resourceBooks.ts) | 9 / 2 | — |
| [frontend/modules/employees/application/business/resourceContext.ts](../../frontend/modules/employees/application/business/resourceContext.ts) | 8 / 1 | — |
| [frontend/modules/employees/application/business/resourceMemory.ts](../../frontend/modules/employees/application/business/resourceMemory.ts) | 5 / 1 | — |
| [frontend/modules/employees/application/business/resourcePlugins.ts](../../frontend/modules/employees/application/business/resourcePlugins.ts) | 4 / 2 | — |
| [frontend/modules/employees/application/business/resourceResearch.ts](../../frontend/modules/employees/application/business/resourceResearch.ts) | 8 / 1 | — |
| [frontend/modules/employees/application/business/resourceSkills.ts](../../frontend/modules/employees/application/business/resourceSkills.ts) | 11 / 1 | — |
| [frontend/modules/employees/application/business/resourceSupport.ts](../../frontend/modules/employees/application/business/resourceSupport.ts) | 4 / 20 | — |
| [frontend/modules/employees/application/business/resources.ts](../../frontend/modules/employees/application/business/resources.ts) | 7 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/runtime.ts](../../frontend/modules/employees/application/business/runtime.ts) | 10 / 1 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/business/workplace.ts](../../frontend/modules/employees/application/business/workplace.ts) | 18 / 2 | [M110](../../specs/110-m110/plan.md) |
| [frontend/modules/employees/application/chatHistory.ts](../../frontend/modules/employees/application/chatHistory.ts) | 0 / 1 | [M68](../../specs/068-m68/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/application/companyActions.ts](../../frontend/modules/employees/application/companyActions.ts) | 10 / 1 | [M101](../../specs/101-m101/plan.md)、[M106](../../specs/106-m106/plan.md) |
| [frontend/modules/employees/application/companyAssistant.ts](../../frontend/modules/employees/application/companyAssistant.ts) | 20 / 5 | [M101](../../specs/101-m101/plan.md)、[M106](../../specs/106-m106/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/application/companyFinance.ts](../../frontend/modules/employees/application/companyFinance.ts) | 8 / 5 | [M109](../../specs/109-m109/plan.md) |
| [frontend/modules/employees/application/companyKnowledge.ts](../../frontend/modules/employees/application/companyKnowledge.ts) | 10 / 3 | [M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [frontend/modules/employees/application/companyOffice.ts](../../frontend/modules/employees/application/companyOffice.ts) | 9 / 3 | [M108](../../specs/108-m108/plan.md) |
| [frontend/modules/employees/application/companyOperations.ts](../../frontend/modules/employees/application/companyOperations.ts) | 11 / 2 | [M107](../../specs/107-m107/plan.md) |
| [frontend/modules/employees/application/companyOrders.ts](../../frontend/modules/employees/application/companyOrders.ts) | 21 / 16 | [M105](../../specs/105-m105/plan.md)、[M107](../../specs/107-m107/plan.md)、[M109](../../specs/109-m109/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/application/companyTeam.ts](../../frontend/modules/employees/application/companyTeam.ts) | 9 / 3 | [M106](../../specs/106-m106/plan.md) |
| [frontend/modules/employees/application/companyTools.ts](../../frontend/modules/employees/application/companyTools.ts) | 13 / 28 | [M102](../../specs/102-m102/plan.md)、[M103](../../specs/103-m103/plan.md) |
| [frontend/modules/employees/application/deliveryTitle.ts](../../frontend/modules/employees/application/deliveryTitle.ts) | 1 / 2 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/application/directDispatch.ts](../../frontend/modules/employees/application/directDispatch.ts) | 10 / 3 | [M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/application/entryActor.ts](../../frontend/modules/employees/application/entryActor.ts) | 3 / 9 | — |
| [frontend/modules/employees/application/executionPolicy.ts](../../frontend/modules/employees/application/executionPolicy.ts) | 0 / 5 | [M71](../../specs/071-m71/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/application/goalScope.ts](../../frontend/modules/employees/application/goalScope.ts) | 5 / 3 | [M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/application/pi.ts](../../frontend/modules/employees/application/pi.ts) | 5 / 48 | [M2](../../specs/002-m02/plan.md)、[M30](../../specs/030-m30/plan.md) |
| [frontend/modules/employees/application/planning.ts](../../frontend/modules/employees/application/planning.ts) | 10 / 2 | [M43](../../specs/043-m43/plan.md) |
| [frontend/modules/employees/application/readMaterial.ts](../../frontend/modules/employees/application/readMaterial.ts) | 2 / 4 | [M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/application/tasks.ts](../../frontend/modules/employees/application/tasks.ts) | 11 / 1 | [M2](../../specs/002-m02/plan.md) |
| [frontend/modules/employees/hooks/chatDelivery.ts](../../frontend/modules/employees/hooks/chatDelivery.ts) | 1 / 1 | [M68](../../specs/068-m68/plan.md) |
| [frontend/modules/employees/hooks/entryClient.ts](../../frontend/modules/employees/hooks/entryClient.ts) | 6 / 17 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M89](../../specs/089-m89/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/hooks/entryConsent.ts](../../frontend/modules/employees/hooks/entryConsent.ts) | 6 / 4 | [M104](../../specs/104-m104/plan.md) |
| [frontend/modules/employees/hooks/entryFeedback.ts](../../frontend/modules/employees/hooks/entryFeedback.ts) | 4 / 2 | [M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/hooks/harnessClient.ts](../../frontend/modules/employees/hooks/harnessClient.ts) | 12 / 27 | [M68](../../specs/068-m68/plan.md)、[M69](../../specs/069-m69/plan.md)、[M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M81](../../specs/081-m81/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M89](../../specs/089-m89/plan.md)、[M95](../../specs/095-m95/plan.md)、[M96](../../specs/096-m96/plan.md)、[M104](../../specs/104-m104/plan.md) |
| [frontend/modules/employees/hooks/invitations.ts](../../frontend/modules/employees/hooks/invitations.ts) | 1 / 2 | [M82](../../specs/082-m82/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [frontend/modules/employees/hooks/toolActivity.ts](../../frontend/modules/employees/hooks/toolActivity.ts) | 1 / 1 | [M83](../../specs/083-m83/plan.md) |
| [frontend/modules/employees/hooks/useExperience.ts](../../frontend/modules/employees/hooks/useExperience.ts) | 3 / 6 | [M75](../../specs/075-m75/plan.md) |
| [frontend/modules/employees/hooks/useMemoryDesk.ts](../../frontend/modules/employees/hooks/useMemoryDesk.ts) | 2 / 2 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [frontend/modules/employees/hooks/useMemoryIndex.ts](../../frontend/modules/employees/hooks/useMemoryIndex.ts) | 2 / 3 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [frontend/modules/employees/hooks/useStaffChat.ts](../../frontend/modules/employees/hooks/useStaffChat.ts) | 9 / 2 | [M68](../../specs/068-m68/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/hooks/useWorkStatus.ts](../../frontend/modules/employees/hooks/useWorkStatus.ts) | 2 / 13 | [M76](../../specs/076-m76/plan.md)、[M93](../../specs/093-m93/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/modules/employees/hooks/workTransfer.ts](../../frontend/modules/employees/hooks/workTransfer.ts) | 3 / 4 | [M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/AgentSettings.tsx](../../frontend/modules/employees/views/AgentSettings.tsx) | 7 / 7 | [M8](../../specs/008-m08/plan.md) |
| [frontend/modules/employees/views/AutonomousSchedules.tsx](../../frontend/modules/employees/views/AutonomousSchedules.tsx) | 8 / 2 | [M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/Career.tsx](../../frontend/modules/employees/views/Career.tsx) | 2 / 3 | — |
| [frontend/modules/employees/views/CompanyAssistant.tsx](../../frontend/modules/employees/views/CompanyAssistant.tsx) | 9 / 1 | [M101](../../specs/101-m101/plan.md)、[M117](../../specs/117-m117/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/views/ConfirmReasons.tsx](../../frontend/modules/employees/views/ConfirmReasons.tsx) | 1 / 3 | [M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/views/Continuation.tsx](../../frontend/modules/employees/views/Continuation.tsx) | 1 / 1 | [M77](../../specs/077-m77/plan.md) |
| [frontend/modules/employees/views/Delivery.tsx](../../frontend/modules/employees/views/Delivery.tsx) | 23 / 6 | [M2](../../specs/002-m02/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/DeliveryReader.tsx](../../frontend/modules/employees/views/DeliveryReader.tsx) | 7 / 4 | [M4](../../specs/004-m04/plan.md)、[M81](../../specs/081-m81/plan.md)、[M113](../../specs/113-m113/plan.md) |
| [frontend/modules/employees/views/DeliveryReview.tsx](../../frontend/modules/employees/views/DeliveryReview.tsx) | 2 / 1 | [M78](../../specs/078-m78/plan.md) |
| [frontend/modules/employees/views/EntryActions.tsx](../../frontend/modules/employees/views/EntryActions.tsx) | 6 / 1 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/employees/views/EntryArchive.tsx](../../frontend/modules/employees/views/EntryArchive.tsx) | 7 / 6 | [M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/EntryConsent.tsx](../../frontend/modules/employees/views/EntryConsent.tsx) | 20 / 3 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M88](../../specs/088-m88/plan.md)、[M95](../../specs/095-m95/plan.md)、[M107](../../specs/107-m107/plan.md)、[M118](../../specs/118-m118/plan.md) |
| [frontend/modules/employees/views/EntryFeedback.tsx](../../frontend/modules/employees/views/EntryFeedback.tsx) | 5 / 1 | [M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/EntryMode.tsx](../../frontend/modules/employees/views/EntryMode.tsx) | 2 / 5 | [M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/EntryWork.tsx](../../frontend/modules/employees/views/EntryWork.tsx) | 11 / 4 | [M3](../../specs/003-m03/plan.md)、[M76](../../specs/076-m76/plan.md)、[M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M88](../../specs/088-m88/plan.md)、[M89](../../specs/089-m89/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/modules/employees/views/ExperienceDesk.tsx](../../frontend/modules/employees/views/ExperienceDesk.tsx) | 2 / 2 | [M75](../../specs/075-m75/plan.md) |
| [frontend/modules/employees/views/HarnessDesk.tsx](../../frontend/modules/employees/views/HarnessDesk.tsx) | 28 / 2 | [M68](../../specs/068-m68/plan.md)、[M71](../../specs/071-m71/plan.md)、[M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M88](../../specs/088-m88/plan.md)、[M89](../../specs/089-m89/plan.md)、[M95](../../specs/095-m95/plan.md)、[M96](../../specs/096-m96/plan.md)、[M98](../../specs/098-m98/plan.md)、[M113](../../specs/113-m113/plan.md) |
| [frontend/modules/employees/views/Intervention.tsx](../../frontend/modules/employees/views/Intervention.tsx) | 1 / 2 | — |
| [frontend/modules/employees/views/InvitationProgress.tsx](../../frontend/modules/employees/views/InvitationProgress.tsx) | 2 / 1 | [M82](../../specs/082-m82/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [frontend/modules/employees/views/MemoryChoice.tsx](../../frontend/modules/employees/views/MemoryChoice.tsx) | 2 / 2 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [frontend/modules/employees/views/MemoryDesk.tsx](../../frontend/modules/employees/views/MemoryDesk.tsx) | 6 / 1 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [frontend/modules/employees/views/MemoryLayers.tsx](../../frontend/modules/employees/views/MemoryLayers.tsx) | 1 / 2 | [M90](../../specs/090-m90/plan.md) |
| [frontend/modules/employees/views/Mission.tsx](../../frontend/modules/employees/views/Mission.tsx) | 13 / 2 | [M7](../../specs/007-m07/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/ModelConnections.tsx](../../frontend/modules/employees/views/ModelConnections.tsx) | 2 / 1 | [M33](../../specs/033-m33/plan.md) |
| [frontend/modules/employees/views/ModelsPanel.tsx](../../frontend/modules/employees/views/ModelsPanel.tsx) | 7 / 1 | [M33](../../specs/033-m33/plan.md) |
| [frontend/modules/employees/views/NegotiationProgress.tsx](../../frontend/modules/employees/views/NegotiationProgress.tsx) | 1 / 1 | [M74](../../specs/074-m74/plan.md) |
| [frontend/modules/employees/views/OperationsPanel.tsx](../../frontend/modules/employees/views/OperationsPanel.tsx) | 8 / 1 | [M12](../../specs/012-m12/plan.md) |
| [frontend/modules/employees/views/PlanningPanel.tsx](../../frontend/modules/employees/views/PlanningPanel.tsx) | 5 / 1 | [M43](../../specs/043-m43/plan.md) |
| [frontend/modules/employees/views/SchedulingPanel.tsx](../../frontend/modules/employees/views/SchedulingPanel.tsx) | 13 / 1 | [M35](../../specs/035-m35/plan.md) |
| [frontend/modules/employees/views/SessionNotice.tsx](../../frontend/modules/employees/views/SessionNotice.tsx) | 5 / 5 | [M8](../../specs/008-m08/plan.md)、[M68](../../specs/068-m68/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/StaffChat.tsx](../../frontend/modules/employees/views/StaffChat.tsx) | 6 / 3 | [M68](../../specs/068-m68/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/SupervisorPanel.tsx](../../frontend/modules/employees/views/SupervisorPanel.tsx) | 11 / 4 | [M11](../../specs/011-m11/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/employees/views/ToolActivity.tsx](../../frontend/modules/employees/views/ToolActivity.tsx) | 2 / 1 | [M83](../../specs/083-m83/plan.md) |
| [frontend/modules/employees/views/WakeControl.tsx](../../frontend/modules/employees/views/WakeControl.tsx) | 1 / 2 | [M84](../../specs/084-m84/plan.md) |
| [frontend/modules/employees/views/WorkAttachment.tsx](../../frontend/modules/employees/views/WorkAttachment.tsx) | 1 / 1 | [M113](../../specs/113-m113/plan.md) |
| [frontend/modules/employees/views/WorkStatus.tsx](../../frontend/modules/employees/views/WorkStatus.tsx) | 4 / 2 | [M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M93](../../specs/093-m93/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [frontend/modules/employees/views/WorkStatusPanel.tsx](../../frontend/modules/employees/views/WorkStatusPanel.tsx) | 2 / 3 | [M76](../../specs/076-m76/plan.md) |
| [frontend/modules/employees/views/WorkTransfer.tsx](../../frontend/modules/employees/views/WorkTransfer.tsx) | 5 / 4 | [M8](../../specs/008-m08/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [frontend/modules/knowledge/application/context.ts](../../frontend/modules/knowledge/application/context.ts) | 3 / 3 | [M53](../../specs/053-m53/plan.md) |
| [frontend/modules/knowledge/application/memoryStore.ts](../../frontend/modules/knowledge/application/memoryStore.ts) | 3 / 3 | [M54](../../specs/054-m54/plan.md) |
| [frontend/modules/knowledge/application/research.ts](../../frontend/modules/knowledge/application/research.ts) | 8 / 2 | [M34](../../specs/034-m34/plan.md)、[M36](../../specs/036-m36/plan.md) |
| [frontend/modules/knowledge/application/retrieval.ts](../../frontend/modules/knowledge/application/retrieval.ts) | 4 / 2 | [M38](../../specs/038-m38/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [frontend/modules/knowledge/application/webResearch.ts](../../frontend/modules/knowledge/application/webResearch.ts) | 0 / 4 | [M36](../../specs/036-m36/plan.md)、[M45](../../specs/045-m45/plan.md) |
| [frontend/modules/knowledge/views/AuditFiles.tsx](../../frontend/modules/knowledge/views/AuditFiles.tsx) | 3 / 1 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/knowledge/views/ContextPanel.tsx](../../frontend/modules/knowledge/views/ContextPanel.tsx) | 4 / 1 | [M53](../../specs/053-m53/plan.md) |
| [frontend/modules/knowledge/views/LearningPanel.tsx](../../frontend/modules/knowledge/views/LearningPanel.tsx) | 4 / 1 | [M46](../../specs/046-m46/plan.md) |
| [frontend/modules/knowledge/views/LibraryPanel.tsx](../../frontend/modules/knowledge/views/LibraryPanel.tsx) | 7 / 1 | [M15](../../specs/015-m15/plan.md) |
| [frontend/modules/knowledge/views/MemoryPanel.tsx](../../frontend/modules/knowledge/views/MemoryPanel.tsx) | 3 / 1 | [M34](../../specs/034-m34/plan.md) |
| [frontend/modules/knowledge/views/MemoryStorePanel.tsx](../../frontend/modules/knowledge/views/MemoryStorePanel.tsx) | 4 / 1 | [M54](../../specs/054-m54/plan.md) |
| [frontend/modules/knowledge/views/ResearchPanel.tsx](../../frontend/modules/knowledge/views/ResearchPanel.tsx) | 8 / 1 | — |
| [frontend/modules/knowledge/views/RetrievalPanel.tsx](../../frontend/modules/knowledge/views/RetrievalPanel.tsx) | 5 / 1 | [M38](../../specs/038-m38/plan.md) |
| [frontend/modules/knowledge/views/ServerLibrary.tsx](../../frontend/modules/knowledge/views/ServerLibrary.tsx) | 5 / 1 | [M15](../../specs/015-m15/plan.md)、[M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [frontend/modules/knowledge/views/WebResearchPanel.tsx](../../frontend/modules/knowledge/views/WebResearchPanel.tsx) | 4 / 1 | [M36](../../specs/036-m36/plan.md) |
| [frontend/modules/office/application/amenities.ts](../../frontend/modules/office/application/amenities.ts) | 1 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/art.ts](../../frontend/modules/office/application/art.ts) | 14 / 6 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/contactShade.ts](../../frontend/modules/office/application/contactShade.ts) | 0 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/conversation/focus.ts](../../frontend/modules/office/application/conversation/focus.ts) | 1 / 3 | — |
| [frontend/modules/office/application/conversation/gate.ts](../../frontend/modules/office/application/conversation/gate.ts) | 0 / 2 | — |
| [frontend/modules/office/application/conversation/microphone.ts](../../frontend/modules/office/application/conversation/microphone.ts) | 5 / 1 | — |
| [frontend/modules/office/application/deskDisplay.ts](../../frontend/modules/office/application/deskDisplay.ts) | 3 / 1 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/application/deskReport.ts](../../frontend/modules/office/application/deskReport.ts) | 1 / 2 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/application/deskWork.ts](../../frontend/modules/office/application/deskWork.ts) | 5 / 7 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/application/faceShape.ts](../../frontend/modules/office/application/faceShape.ts) | 1 / 6 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/floorPreviews.ts](../../frontend/modules/office/application/floorPreviews.ts) | 12 / 1 | [M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/application/floorScene.ts](../../frontend/modules/office/application/floorScene.ts) | 8 / 3 | [M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/application/floorStack.ts](../../frontend/modules/office/application/floorStack.ts) | 0 / 4 | [M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/application/layoutArt.ts](../../frontend/modules/office/application/layoutArt.ts) | 2 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/life.ts](../../frontend/modules/office/application/life.ts) | 6 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/localAsset.ts](../../frontend/modules/office/application/localAsset.ts) | 0 / 2 | — |
| [frontend/modules/office/application/manager.ts](../../frontend/modules/office/application/manager.ts) | 5 / 6 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/meetingPlan.ts](../../frontend/modules/office/application/meetingPlan.ts) | 1 / 5 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/office.ts](../../frontend/modules/office/application/office.ts) | 34 / 6 | [M1](../../specs/001-m01/plan.md)、[M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/office/application/patrol.ts](../../frontend/modules/office/application/patrol.ts) | 8 / 4 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/patrolAim.ts](../../frontend/modules/office/application/patrolAim.ts) | 0 / 4 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/patrolHands.ts](../../frontend/modules/office/application/patrolHands.ts) | 1 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/patrolInterior.ts](../../frontend/modules/office/application/patrolInterior.ts) | 2 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/patrolPlayer.ts](../../frontend/modules/office/application/patrolPlayer.ts) | 8 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/detect.ts](../../frontend/modules/office/application/photo/detect.ts) | 1 / 5 | — |
| [frontend/modules/office/application/photo/fit.ts](../../frontend/modules/office/application/photo/fit.ts) | 3 / 4 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/image.ts](../../frontend/modules/office/application/photo/image.ts) | 2 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/inference.ts](../../frontend/modules/office/application/photo/inference.ts) | 0 / 1 | — |
| [frontend/modules/office/application/photo/profiles.ts](../../frontend/modules/office/application/photo/profiles.ts) | 1 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/reconstruct.ts](../../frontend/modules/office/application/photo/reconstruct.ts) | 4 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/surface.ts](../../frontend/modules/office/application/photo/surface.ts) | 2 / 17 | — |
| [frontend/modules/office/application/photo/surfaceStore.ts](../../frontend/modules/office/application/photo/surfaceStore.ts) | 3 / 3 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/application/photo/views.ts](../../frontend/modules/office/application/photo/views.ts) | 5 / 4 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/photo/worker.ts](../../frontend/modules/office/application/photo/worker.ts) | 3 / 0 | — |
| [frontend/modules/office/application/projectRoomScene.ts](../../frontend/modules/office/application/projectRoomScene.ts) | 10 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/roomDiscussion.ts](../../frontend/modules/office/application/roomDiscussion.ts) | 8 / 2 | [M16](../../specs/016-m16/plan.md) |
| [frontend/modules/office/application/seatPicker.ts](../../frontend/modules/office/application/seatPicker.ts) | 1 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/seats.ts](../../frontend/modules/office/application/seats.ts) | 6 / 6 | [M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/application/shade.ts](../../frontend/modules/office/application/shade.ts) | 0 / 6 | — |
| [frontend/modules/office/application/showroom/actor.ts](../../frontend/modules/office/application/showroom/actor.ts) | 9 / 5 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/anatomy.ts](../../frontend/modules/office/application/showroom/anatomy.ts) | 3 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/asset.ts](../../frontend/modules/office/application/showroom/asset.ts) | 0 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/atelier.ts](../../frontend/modules/office/application/showroom/atelier.ts) | 0 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/contour.ts](../../frontend/modules/office/application/showroom/contour.ts) | 1 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/details.ts](../../frontend/modules/office/application/showroom/details.ts) | 2 / 1 | — |
| [frontend/modules/office/application/showroom/expressions.ts](../../frontend/modules/office/application/showroom/expressions.ts) | 4 / 2 | — |
| [frontend/modules/office/application/showroom/facePicking.ts](../../frontend/modules/office/application/showroom/facePicking.ts) | 4 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/figurine.ts](../../frontend/modules/office/application/showroom/figurine.ts) | 6 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/garment.ts](../../frontend/modules/office/application/showroom/garment.ts) | 1 / 1 | — |
| [frontend/modules/office/application/showroom/geometry.ts](../../frontend/modules/office/application/showroom/geometry.ts) | 8 / 11 | [M9](../../specs/009-m09/plan.md)、[M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/application/showroom/meetingSpeech.ts](../../frontend/modules/office/application/showroom/meetingSpeech.ts) | 6 / 1 | [M16](../../specs/016-m16/plan.md) |
| [frontend/modules/office/application/showroom/motion.ts](../../frontend/modules/office/application/showroom/motion.ts) | 17 / 1 | [M9](../../specs/009-m09/plan.md)、[M16](../../specs/016-m16/plan.md) |
| [frontend/modules/office/application/showroom/narration.ts](../../frontend/modules/office/application/showroom/narration.ts) | 9 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/performance.ts](../../frontend/modules/office/application/showroom/performance.ts) | 2 / 10 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/phonemes.ts](../../frontend/modules/office/application/showroom/phonemes.ts) | 3 / 5 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/portrait.ts](../../frontend/modules/office/application/showroom/portrait.ts) | 7 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/preview.ts](../../frontend/modules/office/application/showroom/preview.ts) | 6 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/prosody.ts](../../frontend/modules/office/application/showroom/prosody.ts) | 1 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/roomSound.ts](../../frontend/modules/office/application/showroom/roomSound.ts) | 2 / 5 | — |
| [frontend/modules/office/application/showroom/routes.ts](../../frontend/modules/office/application/showroom/routes.ts) | 5 / 2 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/sculpt.ts](../../frontend/modules/office/application/showroom/sculpt.ts) | 4 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/strands.ts](../../frontend/modules/office/application/showroom/strands.ts) | 2 / 1 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/showroom/voice.ts](../../frontend/modules/office/application/showroom/voice.ts) | 2 / 2 | — |
| [frontend/modules/office/application/showroom/world.ts](../../frontend/modules/office/application/showroom/world.ts) | 11 / 5 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/application/simpleFitting.ts](../../frontend/modules/office/application/simpleFitting.ts) | 4 / 3 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/application/studio.ts](../../frontend/modules/office/application/studio.ts) | 3 / 13 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/office/application/voiceImport.ts](../../frontend/modules/office/application/voiceImport.ts) | 5 / 4 | — |
| [frontend/modules/office/application/voiceStore.ts](../../frontend/modules/office/application/voiceStore.ts) | 4 / 6 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/application/wing.ts](../../frontend/modules/office/application/wing.ts) | 4 / 3 | — |
| [frontend/modules/office/hooks/useMeetingFloor.ts](../../frontend/modules/office/hooks/useMeetingFloor.ts) | 6 / 1 | [M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/ActingPanel.tsx](../../frontend/modules/office/views/ActingPanel.tsx) | 7 / 2 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/views/AppearanceEditor.tsx](../../frontend/modules/office/views/AppearanceEditor.tsx) | 10 / 2 | — |
| [frontend/modules/office/views/AppearanceStage.tsx](../../frontend/modules/office/views/AppearanceStage.tsx) | 7 / 1 | — |
| [frontend/modules/office/views/Avatar.tsx](../../frontend/modules/office/views/Avatar.tsx) | 2 / 21 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/views/Blueprint.tsx](../../frontend/modules/office/views/Blueprint.tsx) | 4 / 1 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/Builder.tsx](../../frontend/modules/office/views/Builder.tsx) | 7 / 1 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/ExpansionPanel.tsx](../../frontend/modules/office/views/ExpansionPanel.tsx) | 13 / 1 | [M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/FaceControls.tsx](../../frontend/modules/office/views/FaceControls.tsx) | 4 / 2 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/views/FittingPlan.tsx](../../frontend/modules/office/views/FittingPlan.tsx) | 5 / 1 | — |
| [frontend/modules/office/views/FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) | 8 / 1 | [M9](../../specs/009-m09/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/FloorRail.tsx](../../frontend/modules/office/views/FloorRail.tsx) | 3 / 2 | [M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/FloorResize.tsx](../../frontend/modules/office/views/FloorResize.tsx) | 3 / 2 | [M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/IndustriesTemplates.tsx](../../frontend/modules/office/views/IndustriesTemplates.tsx) | 1 / 2 | [M25](../../specs/025-m25/plan.md) |
| [frontend/modules/office/views/Industry.tsx](../../frontend/modules/office/views/Industry.tsx) | 5 / 2 | [M25](../../specs/025-m25/plan.md) |
| [frontend/modules/office/views/InteriorEditor.tsx](../../frontend/modules/office/views/InteriorEditor.tsx) | 8 / 2 | [M1](../../specs/001-m01/plan.md)、[M10](../../specs/010-m10/plan.md) |
| [frontend/modules/office/views/LightPicker.tsx](../../frontend/modules/office/views/LightPicker.tsx) | 1 / 1 | [M6](../../specs/006-m06/plan.md) |
| [frontend/modules/office/views/MacHostPanel.tsx](../../frontend/modules/office/views/MacHostPanel.tsx) | 2 / 1 | [M62](../../specs/062-m62/plan.md)、[M111](../../specs/111-m111/plan.md)、[M113](../../specs/113-m113/plan.md)、[M115](../../specs/115-m115/plan.md) |
| [frontend/modules/office/views/MeetingLevel.tsx](../../frontend/modules/office/views/MeetingLevel.tsx) | 11 / 1 | [M21](../../specs/021-m21/plan.md) |
| [frontend/modules/office/views/PhotoPanel.tsx](../../frontend/modules/office/views/PhotoPanel.tsx) | 2 / 1 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/office/views/Portrait.tsx](../../frontend/modules/office/views/Portrait.tsx) | 2 / 3 | [M9](../../specs/009-m09/plan.md) |
| [frontend/modules/office/views/RoomChat.tsx](../../frontend/modules/office/views/RoomChat.tsx) | 3 / 1 | [M16](../../specs/016-m16/plan.md) |
| [frontend/modules/office/views/RoomPreview.tsx](../../frontend/modules/office/views/RoomPreview.tsx) | 7 / 1 | — |
| [frontend/modules/office/views/RoomProject.tsx](../../frontend/modules/office/views/RoomProject.tsx) | 4 / 1 | [M107](../../specs/107-m107/plan.md) |
| [frontend/modules/office/views/SocialPanel.tsx](../../frontend/modules/office/views/SocialPanel.tsx) | 6 / 1 | [M20](../../specs/020-m20/plan.md) |
| [frontend/modules/office/views/TalentPanel.tsx](../../frontend/modules/office/views/TalentPanel.tsx) | 5 / 1 | [M17](../../specs/017-m17/plan.md) |
| [frontend/modules/office/views/VoiceBar.tsx](../../frontend/modules/office/views/VoiceBar.tsx) | 11 / 3 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/office/views/VoiceImport.tsx](../../frontend/modules/office/views/VoiceImport.tsx) | 2 / 1 | — |
| [frontend/modules/office/views/expansionPlan.tsx](../../frontend/modules/office/views/expansionPlan.tsx) | 4 / 1 | — |
| [frontend/modules/office/views/floorNavigation.ts](../../frontend/modules/office/views/floorNavigation.ts) | 0 / 7 | — |
| [frontend/modules/office/views/usePhotoFit.ts](../../frontend/modules/office/views/usePhotoFit.ts) | 4 / 3 | [M1](../../specs/001-m01/plan.md) |
| [frontend/modules/organization/application/billing.ts](../../frontend/modules/organization/application/billing.ts) | 0 / 2 | [M61](../../specs/061-m61/plan.md) |
| [frontend/modules/organization/application/expansion.ts](../../frontend/modules/organization/application/expansion.ts) | 7 / 3 | — |
| [frontend/modules/organization/application/tenants.ts](../../frontend/modules/organization/application/tenants.ts) | 1 / 2 | [M59](../../specs/059-m59/plan.md) |
| [frontend/modules/organization/hooks/enterprise.ts](../../frontend/modules/organization/hooks/enterprise.ts) | 1 / 4 | — |
| [frontend/modules/organization/views/BillingPanel.tsx](../../frontend/modules/organization/views/BillingPanel.tsx) | 5 / 1 | [M61](../../specs/061-m61/plan.md) |
| [frontend/modules/organization/views/FinancePanel.tsx](../../frontend/modules/organization/views/FinancePanel.tsx) | 3 / 1 | [M19](../../specs/019-m19/plan.md) |
| [frontend/modules/organization/views/MarketplacePanel.tsx](../../frontend/modules/organization/views/MarketplacePanel.tsx) | 5 / 1 | [M24](../../specs/024-m24/plan.md) |
| [frontend/modules/organization/views/TenantsPanel.tsx](../../frontend/modules/organization/views/TenantsPanel.tsx) | 5 / 1 | [M59](../../specs/059-m59/plan.md) |
| [frontend/modules/platform/application/briefing.ts](../../frontend/modules/platform/application/briefing.ts) | 2 / 1 | [M5](../../specs/005-m05/plan.md) |
| [frontend/modules/platform/application/cloud.ts](../../frontend/modules/platform/application/cloud.ts) | 4 / 23 | [M22](../../specs/022-m22/plan.md)、[M28](../../specs/028-m28/plan.md) |
| [frontend/modules/platform/application/cloudTasks.ts](../../frontend/modules/platform/application/cloudTasks.ts) | 2 / 2 | [M40](../../specs/040-m40/plan.md) |
| [frontend/modules/platform/application/desktopImport.ts](../../frontend/modules/platform/application/desktopImport.ts) | 2 / 1 | [M112](../../specs/112-m112/plan.md) |
| [frontend/modules/platform/application/deviceWork.ts](../../frontend/modules/platform/application/deviceWork.ts) | 2 / 2 | [M99](../../specs/099-m99/plan.md) |
| [frontend/modules/platform/application/dispatch.ts](../../frontend/modules/platform/application/dispatch.ts) | 9 / 4 | [M2](../../specs/002-m02/plan.md)、[M4](../../specs/004-m04/plan.md) |
| [frontend/modules/platform/application/duty.ts](../../frontend/modules/platform/application/duty.ts) | 7 / 40 | [M5](../../specs/005-m05/plan.md)、[M12](../../specs/012-m12/plan.md)、[M19](../../specs/019-m19/plan.md)、[M29](../../specs/029-m29/plan.md)、[M57](../../specs/057-m57/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [frontend/modules/platform/application/localSessions.ts](../../frontend/modules/platform/application/localSessions.ts) | 0 / 2 | — |
| [frontend/modules/platform/application/persistentWorkspace.ts](../../frontend/modules/platform/application/persistentWorkspace.ts) | 6 / 2 | [M50](../../specs/050-m50/plan.md) |
| [frontend/modules/platform/application/speechReceipts.ts](../../frontend/modules/platform/application/speechReceipts.ts) | 3 / 1 | [M16](../../specs/016-m16/plan.md) |
| [frontend/modules/platform/application/storage.ts](../../frontend/modules/platform/application/storage.ts) | 3 / 5 | [M1](../../specs/001-m01/plan.md)、[M28](../../specs/028-m28/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [frontend/modules/platform/application/sync.ts](../../frontend/modules/platform/application/sync.ts) | 4 / 3 | [M31](../../specs/031-m31/plan.md) |
| [frontend/modules/platform/application/workers.ts](../../frontend/modules/platform/application/workers.ts) | 2 / 2 | — |
| [frontend/modules/platform/application/workspace.ts](../../frontend/modules/platform/application/workspace.ts) | 12 / 117 | [M68](../../specs/068-m68/plan.md)、[M101](../../specs/101-m101/plan.md)、[M106](../../specs/106-m106/plan.md) |
| [frontend/modules/platform/views/Briefing.tsx](../../frontend/modules/platform/views/Briefing.tsx) | 6 / 5 | [M5](../../specs/005-m05/plan.md) |
| [frontend/modules/platform/views/CloudPanel.tsx](../../frontend/modules/platform/views/CloudPanel.tsx) | 8 / 1 | [M22](../../specs/022-m22/plan.md)、[M31](../../specs/031-m31/plan.md)、[M99](../../specs/099-m99/plan.md) |
| [frontend/modules/platform/views/CloudRun.tsx](../../frontend/modules/platform/views/CloudRun.tsx) | 1 / 1 | [M22](../../specs/022-m22/plan.md) |
| [frontend/modules/platform/views/CloudTasksPanel.tsx](../../frontend/modules/platform/views/CloudTasksPanel.tsx) | 3 / 1 | [M40](../../specs/040-m40/plan.md) |
| [frontend/modules/platform/views/DeviceWork.tsx](../../frontend/modules/platform/views/DeviceWork.tsx) | 2 / 1 | [M99](../../specs/099-m99/plan.md) |
| [frontend/modules/platform/views/PersistentWorkspacePanel.tsx](../../frontend/modules/platform/views/PersistentWorkspacePanel.tsx) | 8 / 1 | [M50](../../specs/050-m50/plan.md) |
| [frontend/modules/platform/views/Preferences.tsx](../../frontend/modules/platform/views/Preferences.tsx) | 3 / 2 | — |
| [frontend/modules/platform/views/StoragePanel.tsx](../../frontend/modules/platform/views/StoragePanel.tsx) | 4 / 1 | [M28](../../specs/028-m28/plan.md) |
| [frontend/modules/platform/views/SyncMerge.tsx](../../frontend/modules/platform/views/SyncMerge.tsx) | 2 / 1 | [M31](../../specs/031-m31/plan.md) |
| [frontend/modules/platform/views/WorkersPanel.tsx](../../frontend/modules/platform/views/WorkersPanel.tsx) | 6 / 1 | [M60](../../specs/060-m60/plan.md) |
| [frontend/modules/projects/application/approval.ts](../../frontend/modules/projects/application/approval.ts) | 1 / 2 | [M65](../../specs/065-m65/plan.md) |
| [frontend/modules/projects/application/cover.ts](../../frontend/modules/projects/application/cover.ts) | 1 / 3 | — |
| [frontend/modules/projects/application/desktopActions.ts](../../frontend/modules/projects/application/desktopActions.ts) | 2 / 3 | [M58](../../specs/058-m58/plan.md) |
| [frontend/modules/projects/application/documentsRead.ts](../../frontend/modules/projects/application/documentsRead.ts) | 2 / 4 | [M18](../../specs/018-m18/plan.md)、[M39](../../specs/039-m39/plan.md) |
| [frontend/modules/projects/application/entryRevision.ts](../../frontend/modules/projects/application/entryRevision.ts) | 6 / 3 | [M81](../../specs/081-m81/plan.md) |
| [frontend/modules/projects/application/execution.ts](../../frontend/modules/projects/application/execution.ts) | 9 / 2 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/application/packaging.ts](../../frontend/modules/projects/application/packaging.ts) | 2 / 2 | [M66](../../specs/066-m66/plan.md) |
| [frontend/modules/projects/application/revisions.ts](../../frontend/modules/projects/application/revisions.ts) | 7 / 2 | [M4](../../specs/004-m04/plan.md) |
| [frontend/modules/projects/application/scheduling.ts](../../frontend/modules/projects/application/scheduling.ts) | 7 / 3 | [M63](../../specs/063-m63/plan.md) |
| [frontend/modules/projects/application/worker64.ts](../../frontend/modules/projects/application/worker64.ts) | 2 / 1 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/application/workflow.ts](../../frontend/modules/projects/application/workflow.ts) | 2 / 5 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/ApprovalPanel.tsx](../../frontend/modules/projects/views/ApprovalPanel.tsx) | 4 / 1 | [M65](../../specs/065-m65/plan.md) |
| [frontend/modules/projects/views/Article.tsx](../../frontend/modules/projects/views/Article.tsx) | 0 / 2 | — |
| [frontend/modules/projects/views/DeliveryHub.tsx](../../frontend/modules/projects/views/DeliveryHub.tsx) | 3 / 2 | — |
| [frontend/modules/projects/views/DesktopActionsPanel.tsx](../../frontend/modules/projects/views/DesktopActionsPanel.tsx) | 8 / 1 | [M58](../../specs/058-m58/plan.md) |
| [frontend/modules/projects/views/DocumentsPanel.tsx](../../frontend/modules/projects/views/DocumentsPanel.tsx) | 6 / 1 | [M18](../../specs/018-m18/plan.md) |
| [frontend/modules/projects/views/ExecutionPanel.tsx](../../frontend/modules/projects/views/ExecutionPanel.tsx) | 4 / 1 | [M64](../../specs/064-m64/plan.md) |
| [frontend/modules/projects/views/FileCenter.tsx](../../frontend/modules/projects/views/FileCenter.tsx) | 5 / 2 | [M117](../../specs/117-m117/plan.md) |
| [frontend/modules/projects/views/GoalManagement.tsx](../../frontend/modules/projects/views/GoalManagement.tsx) | 7 / 1 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/projects/views/GoalProject.tsx](../../frontend/modules/projects/views/GoalProject.tsx) | 8 / 5 | [M3](../../specs/003-m03/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [frontend/modules/projects/views/PackagingPanel.tsx](../../frontend/modules/projects/views/PackagingPanel.tsx) | 4 / 1 | [M66](../../specs/066-m66/plan.md) |
| [frontend/modules/projects/views/ProceduresPanel.tsx](../../frontend/modules/projects/views/ProceduresPanel.tsx) | 4 / 1 | [M27](../../specs/027-m27/plan.md) |
| [frontend/modules/projects/views/ProjectFiles.tsx](../../frontend/modules/projects/views/ProjectFiles.tsx) | 13 / 1 | [M4](../../specs/004-m04/plan.md) |
| [frontend/modules/projects/views/ProjectForms.tsx](../../frontend/modules/projects/views/ProjectForms.tsx) | 11 / 2 | [M3](../../specs/003-m03/plan.md) |
| [frontend/modules/projects/views/RetrospectivePanel.tsx](../../frontend/modules/projects/views/RetrospectivePanel.tsx) | 4 / 1 | [M26](../../specs/026-m26/plan.md) |
| [frontend/modules/projects/views/RevisionForm.tsx](../../frontend/modules/projects/views/RevisionForm.tsx) | 11 / 1 | [M4](../../specs/004-m04/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [frontend/modules/projects/views/SchedulingPanel.tsx](../../frontend/modules/projects/views/SchedulingPanel.tsx) | 5 / 1 | [M63](../../specs/063-m63/plan.md) |
| [frontend/modules/projects/views/WorkflowCanvas.tsx](../../frontend/modules/projects/views/WorkflowCanvas.tsx) | 2 / 1 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/WorkflowPanel.tsx](../../frontend/modules/projects/views/WorkflowPanel.tsx) | 4 / 1 | [M56](../../specs/056-m56/plan.md) |
| [frontend/modules/projects/views/usePngDownload.ts](../../frontend/modules/projects/views/usePngDownload.ts) | 1 / 2 | [M4](../../specs/004-m04/plan.md)、[M18](../../specs/018-m18/plan.md) |
| [frontend/modules/quality/application/aftercare.ts](../../frontend/modules/quality/application/aftercare.ts) | 6 / 0 | — |
| [frontend/modules/quality/application/evaluation.ts](../../frontend/modules/quality/application/evaluation.ts) | 4 / 4 | [M57](../../specs/057-m57/plan.md) |
| [frontend/modules/quality/application/playback.ts](../../frontend/modules/quality/application/playback.ts) | 1 / 2 | [M67](../../specs/067-m67/plan.md) |
| [frontend/modules/quality/application/review.ts](../../frontend/modules/quality/application/review.ts) | 5 / 2 | [M52](../../specs/052-m52/plan.md)、[M101](../../specs/101-m101/plan.md) |
| [frontend/modules/quality/application/trace.ts](../../frontend/modules/quality/application/trace.ts) | 1 / 27 | [M47](../../specs/047-m47/plan.md)、[M48](../../specs/048-m48/plan.md) |
| [frontend/modules/quality/application/traces.ts](../../frontend/modules/quality/application/traces.ts) | 7 / 3 | [M47](../../specs/047-m47/plan.md) |
| [frontend/modules/quality/views/AftercareHome.tsx](../../frontend/modules/quality/views/AftercareHome.tsx) | 1 / 1 | — |
| [frontend/modules/quality/views/EvaluationPanel.tsx](../../frontend/modules/quality/views/EvaluationPanel.tsx) | 10 / 1 | [M57](../../specs/057-m57/plan.md) |
| [frontend/modules/quality/views/ModelCheckPanel.tsx](../../frontend/modules/quality/views/ModelCheckPanel.tsx) | 7 / 1 | [M30](../../specs/030-m30/plan.md) |
| [frontend/modules/quality/views/PlaybackPanel.tsx](../../frontend/modules/quality/views/PlaybackPanel.tsx) | 4 / 1 | [M67](../../specs/067-m67/plan.md) |
| [frontend/modules/quality/views/ReviewPanel.tsx](../../frontend/modules/quality/views/ReviewPanel.tsx) | 7 / 1 | [M52](../../specs/052-m52/plan.md) |
| [frontend/modules/quality/views/TracesPanel.tsx](../../frontend/modules/quality/views/TracesPanel.tsx) | 5 / 1 | [M47](../../specs/047-m47/plan.md) |
| [frontend/modules/tools/application/browser.ts](../../frontend/modules/tools/application/browser.ts) | 1 / 3 | [M45](../../specs/045-m45/plan.md) |
| [frontend/modules/tools/application/dynamicBrowser.ts](../../frontend/modules/tools/application/dynamicBrowser.ts) | 3 / 3 | [M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/application/integrations.ts](../../frontend/modules/tools/application/integrations.ts) | 3 / 3 | [M37](../../specs/037-m37/plan.md)、[M97](../../specs/097-m97/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [frontend/modules/tools/application/plugins.ts](../../frontend/modules/tools/application/plugins.ts) | 4 / 9 | [M55](../../specs/055-m55/plan.md)、[M83](../../specs/083-m83/plan.md)、[M95](../../specs/095-m95/plan.md)、[M103](../../specs/103-m103/plan.md) |
| [frontend/modules/tools/application/runtime.ts](../../frontend/modules/tools/application/runtime.ts) | 2 / 6 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/application/sandbox.ts](../../frontend/modules/tools/application/sandbox.ts) | 3 / 2 | [M39](../../specs/039-m39/plan.md) |
| [frontend/modules/tools/application/software.ts](../../frontend/modules/tools/application/software.ts) | 1 / 1 | — |
| [frontend/modules/tools/application/toolRun.ts](../../frontend/modules/tools/application/toolRun.ts) | 2 / 2 | [M14](../../specs/014-m14/plan.md) |
| [frontend/modules/tools/views/BrowserPanel.tsx](../../frontend/modules/tools/views/BrowserPanel.tsx) | 6 / 1 | [M45](../../specs/045-m45/plan.md) |
| [frontend/modules/tools/views/DynamicBrowserPanel.tsx](../../frontend/modules/tools/views/DynamicBrowserPanel.tsx) | 5 / 1 | [M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/views/DynamicBrowserWindow.tsx](../../frontend/modules/tools/views/DynamicBrowserWindow.tsx) | 4 / 1 | [M49](../../specs/049-m49/plan.md) |
| [frontend/modules/tools/views/IntegrationsPanel.tsx](../../frontend/modules/tools/views/IntegrationsPanel.tsx) | 4 / 1 | [M37](../../specs/037-m37/plan.md)、[M97](../../specs/097-m97/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [frontend/modules/tools/views/PluginsPanel.tsx](../../frontend/modules/tools/views/PluginsPanel.tsx) | 6 / 1 | [M55](../../specs/055-m55/plan.md)、[M83](../../specs/083-m83/plan.md)、[M95](../../specs/095-m95/plan.md) |
| [frontend/modules/tools/views/Recipes.tsx](../../frontend/modules/tools/views/Recipes.tsx) | 6 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/views/RuntimePanel.tsx](../../frontend/modules/tools/views/RuntimePanel.tsx) | 6 / 1 | [M44](../../specs/044-m44/plan.md) |
| [frontend/modules/tools/views/SandboxPanel.tsx](../../frontend/modules/tools/views/SandboxPanel.tsx) | 7 / 1 | [M39](../../specs/039-m39/plan.md) |
| [frontend/modules/tools/views/SkillsPanel.tsx](../../frontend/modules/tools/views/SkillsPanel.tsx) | 5 / 1 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [frontend/modules/tools/views/Workflow.tsx](../../frontend/modules/tools/views/Workflow.tsx) | 2 / 1 | [M48](../../specs/048-m48/plan.md) |

## 前端 · 传输 · 10

发起获准的请求，处理会话切换、取消和迟到回执。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/infrastructure/files.ts](../../frontend/infrastructure/files.ts) | 0 / 33 | [M113](../../specs/113-m113/plan.md) |
| [frontend/infrastructure/transport/client.ts](../../frontend/infrastructure/transport/client.ts) | 1 / 4 | [M112](../../specs/112-m112/plan.md) |
| [frontend/infrastructure/transport/cloud.ts](../../frontend/infrastructure/transport/cloud.ts) | 3 / 1 | [M22](../../specs/022-m22/plan.md) |
| [frontend/infrastructure/transport/connectors.ts](../../frontend/infrastructure/transport/connectors.ts) | 1 / 9 | [M37](../../specs/037-m37/plan.md)、[M97](../../specs/097-m97/plan.md) |
| [frontend/infrastructure/transport/desktop.ts](../../frontend/infrastructure/transport/desktop.ts) | 0 / 13 | [M111](../../specs/111-m111/plan.md)、[M112](../../specs/112-m112/plan.md)、[M113](../../specs/113-m113/plan.md) |
| [frontend/infrastructure/transport/dutyHistory.ts](../../frontend/infrastructure/transport/dutyHistory.ts) | 3 / 1 | [M5](../../specs/005-m05/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [frontend/infrastructure/transport/employees.ts](../../frontend/infrastructure/transport/employees.ts) | 4 / 3 | [M5](../../specs/005-m05/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [frontend/infrastructure/transport/execution.ts](../../frontend/infrastructure/transport/execution.ts) | 3 / 5 | [M50](../../specs/050-m50/plan.md) |
| [frontend/infrastructure/transport/http.ts](../../frontend/infrastructure/transport/http.ts) | 6 / 22 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md)、[M111](../../specs/111-m111/plan.md) |
| [frontend/infrastructure/transport/models.ts](../../frontend/infrastructure/transport/models.ts) | 6 / 3 | [M30](../../specs/030-m30/plan.md)、[M33](../../specs/033-m33/plan.md)、[M80](../../specs/080-m80/plan.md) |

## 前端 · 宿主与通用逻辑 · 8

托管页面、限制转发路径，组织通用事件和演练。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [frontend/application/pipeline.ts](../../frontend/application/pipeline.ts) | 0 / 2 | — |
| [frontend/contracts/navigation.ts](../../frontend/contracts/navigation.ts) | 0 / 6 | — |
| [frontend/demos/demo.ts](../../frontend/demos/demo.ts) | 6 / 0 | — |
| [frontend/demos/fixtures.ts](../../frontend/demos/fixtures.ts) | 1 / 9 | [M9](../../specs/009-m09/plan.md) |
| [frontend/demos/operationsDemo.ts](../../frontend/demos/operationsDemo.ts) | 9 / 1 | — |
| [frontend/host/bridge.mjs](../../frontend/host/bridge.mjs) | 3 / 1 | — |
| [frontend/host/page.mjs](../../frontend/host/page.mjs) | 0 / 1 | [M80](../../specs/080-m80/plan.md) |
| [frontend/start.mjs](../../frontend/start.mjs) | 2 / 0 | — |

## 后端 · 协议 · 8

校验来源、身份、请求体、路由和响应。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/http/body.ts](../../backend/src/http/body.ts) | 1 / 2 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/http/distribution.ts](../../backend/src/http/distribution.ts) | 2 / 1 | [M116](../../specs/116-m116/plan.md) |
| [backend/src/http/gateway.ts](../../backend/src/http/gateway.ts) | 10 / 2 | [M33](../../specs/033-m33/plan.md)、[M37](../../specs/037-m37/plan.md) |
| [backend/src/http/handler.ts](../../backend/src/http/handler.ts) | 11 / 1 | [M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md)、[M100](../../specs/100-m100/plan.md)、[M111](../../specs/111-m111/plan.md) |
| [backend/src/http/listener.ts](../../backend/src/http/listener.ts) | 5 / 1 | [M100](../../specs/100-m100/plan.md) |
| [backend/src/http/open-errors.ts](../../backend/src/http/open-errors.ts) | 0 / 2 | — |
| [backend/src/http/page.ts](../../backend/src/http/page.ts) | 4 / 3 | [M31](../../specs/031-m31/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [backend/src/http/routes.ts](../../backend/src/http/routes.ts) | 3 / 3 | [M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md)、[M100](../../specs/100-m100/plan.md)、[M111](../../specs/111-m111/plan.md) |

## 后端 · 统一运行时 · 3

命令分发、执行权、版本与回执核对。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/runtime/bindings.ts](../../backend/src/modules/runtime/bindings.ts) | 0 / 7 | [M80](../../specs/080-m80/plan.md) |
| [backend/src/modules/runtime/commands.ts](../../backend/src/modules/runtime/commands.ts) | 1 / 10 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/src/modules/runtime/kernel.ts](../../backend/src/modules/runtime/kernel.ts) | 1 / 8 | [M80](../../specs/080-m80/plan.md)、[M92](../../specs/092-m92/plan.md)、[M93](../../specs/093-m93/plan.md) |

## 后端 · 行为评测 · 11

以隔离工作单运行受控和已授权模型，核对证据与用量并生成脱敏报告。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/evaluation/adapters/cache.ts](../../backend/src/modules/evaluation/adapters/cache.ts) | 4 / 1 | [M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/evaluation/adapters/controlled.ts](../../backend/src/modules/evaluation/adapters/controlled.ts) | 2 / 1 | [M87](../../specs/087-m87/plan.md) |
| [backend/src/modules/evaluation/adapters/office.ts](../../backend/src/modules/evaluation/adapters/office.ts) | 9 / 1 | [M87](../../specs/087-m87/plan.md)、[M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/evaluation/application/evidence.ts](../../backend/src/modules/evaluation/application/evidence.ts) | 2 / 1 | [M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/evaluation/application/service.ts](../../backend/src/modules/evaluation/application/service.ts) | 3 / 1 | [M87](../../specs/087-m87/plan.md) |
| [backend/src/modules/evaluation/controller.ts](../../backend/src/modules/evaluation/controller.ts) | 7 / 1 | [M87](../../specs/087-m87/plan.md)、[M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/evaluation/domain/cases.ts](../../backend/src/modules/evaluation/domain/cases.ts) | 1 / 2 | [M87](../../specs/087-m87/plan.md) |
| [backend/src/modules/evaluation/domain/comparison.ts](../../backend/src/modules/evaluation/domain/comparison.ts) | 1 / 3 | [M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/evaluation/domain/score.ts](../../backend/src/modules/evaluation/domain/score.ts) | 1 / 2 | [M87](../../specs/087-m87/plan.md) |
| [backend/src/modules/evaluation/domain/types.ts](../../backend/src/modules/evaluation/domain/types.ts) | 0 / 5 | [M87](../../specs/087-m87/plan.md) |
| [backend/src/modules/evaluation/route-controller.ts](../../backend/src/modules/evaluation/route-controller.ts) | 7 / 0 | [M94](../../specs/094-m94/plan.md) |

## 后端 · 员工 · 81

成员授权、决策互斥、委派、工具、异步回执及恢复。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/employees/adapters/board.ts](../../backend/src/modules/employees/adapters/board.ts) | 4 / 1 | [M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/adapters/decision-model.ts](../../backend/src/modules/employees/adapters/decision-model.ts) | 7 / 2 | [M33](../../specs/033-m33/plan.md)、[M71](../../specs/071-m71/plan.md)、[M75](../../specs/075-m75/plan.md)、[M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/employees/adapters/employee-rows.ts](../../backend/src/modules/employees/adapters/employee-rows.ts) | 7 / 5 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/employees/adapters/entry-index.ts](../../backend/src/modules/employees/adapters/entry-index.ts) | 7 / 3 | [M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/employees/adapters/experience.ts](../../backend/src/modules/employees/adapters/experience.ts) | 5 / 2 | [M72](../../specs/072-m72/plan.md)、[M75](../../specs/075-m75/plan.md) |
| [backend/src/modules/employees/adapters/mcp.ts](../../backend/src/modules/employees/adapters/mcp.ts) | 6 / 2 | [M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md)、[M96](../../specs/096-m96/plan.md) |
| [backend/src/modules/employees/adapters/memory.ts](../../backend/src/modules/employees/adapters/memory.ts) | 5 / 3 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/adapters/models.ts](../../backend/src/modules/employees/adapters/models.ts) | 8 / 2 | [M5](../../specs/005-m05/plan.md)、[M71](../../specs/071-m71/plan.md)、[M75](../../specs/075-m75/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M94](../../specs/094-m94/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/employees/adapters/postgres.ts](../../backend/src/modules/employees/adapters/postgres.ts) | 5 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/adapters/review-sources.ts](../../backend/src/modules/employees/adapters/review-sources.ts) | 2 / 1 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M82](../../specs/082-m82/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/employees/adapters/sessions.ts](../../backend/src/modules/employees/adapters/sessions.ts) | 1 / 2 | [M72](../../specs/072-m72/plan.md) |
| [backend/src/modules/employees/adapters/sqlite.ts](../../backend/src/modules/employees/adapters/sqlite.ts) | 9 / 1 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M79](../../specs/079-m79/plan.md)、[M85](../../specs/085-m85/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/adapters/work-payloads.ts](../../backend/src/modules/employees/adapters/work-payloads.ts) | 4 / 6 | [M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/employees/adapters/work-status.ts](../../backend/src/modules/employees/adapters/work-status.ts) | 8 / 2 | [M72](../../specs/072-m72/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/batch-journal.ts](../../backend/src/modules/employees/application/batch-journal.ts) | 5 / 3 | [M82](../../specs/082-m82/plan.md) |
| [backend/src/modules/employees/application/board-view.ts](../../backend/src/modules/employees/application/board-view.ts) | 1 / 3 | — |
| [backend/src/modules/employees/application/calls.ts](../../backend/src/modules/employees/application/calls.ts) | 5 / 1 | [M68](../../specs/068-m68/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [backend/src/modules/employees/application/commands.ts](../../backend/src/modules/employees/application/commands.ts) | 16 / 1 | [M68](../../specs/068-m68/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M81](../../specs/081-m81/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md)、[M88](../../specs/088-m88/plan.md)、[M99](../../specs/099-m99/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [backend/src/modules/employees/application/deadline-timers.ts](../../backend/src/modules/employees/application/deadline-timers.ts) | 0 / 2 | [M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/application/desk-screens.ts](../../backend/src/modules/employees/application/desk-screens.ts) | 7 / 1 | [M76](../../specs/076-m76/plan.md) |
| [backend/src/modules/employees/application/device-work.ts](../../backend/src/modules/employees/application/device-work.ts) | 7 / 1 | [M99](../../specs/099-m99/plan.md) |
| [backend/src/modules/employees/application/dissent.ts](../../backend/src/modules/employees/application/dissent.ts) | 6 / 1 | [M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/employee-store.ts](../../backend/src/modules/employees/application/employee-store.ts) | 4 / 12 | [M72](../../specs/072-m72/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/application/entry-feedback.ts](../../backend/src/modules/employees/application/entry-feedback.ts) | 7 / 1 | [M88](../../specs/088-m88/plan.md) |
| [backend/src/modules/employees/application/entry.ts](../../backend/src/modules/employees/application/entry.ts) | 12 / 5 | [M81](../../specs/081-m81/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md)、[M88](../../specs/088-m88/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/experience-commands.ts](../../backend/src/modules/employees/application/experience-commands.ts) | 9 / 2 | [M75](../../specs/075-m75/plan.md) |
| [backend/src/modules/employees/application/experience-tools.ts](../../backend/src/modules/employees/application/experience-tools.ts) | 4 / 3 | [M75](../../specs/075-m75/plan.md) |
| [backend/src/modules/employees/application/grant-tools.ts](../../backend/src/modules/employees/application/grant-tools.ts) | 8 / 1 | [M48](../../specs/048-m48/plan.md)、[M69](../../specs/069-m69/plan.md)、[M95](../../specs/095-m95/plan.md)、[M96](../../specs/096-m96/plan.md) |
| [backend/src/modules/employees/application/invitation-deadlines.ts](../../backend/src/modules/employees/application/invitation-deadlines.ts) | 4 / 1 | [M82](../../specs/082-m82/plan.md) |
| [backend/src/modules/employees/application/invitation-journal.ts](../../backend/src/modules/employees/application/invitation-journal.ts) | 5 / 10 | [M82](../../specs/082-m82/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/invitations.ts](../../backend/src/modules/employees/application/invitations.ts) | 7 / 8 | [M82](../../specs/082-m82/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/knowledge-tools.ts](../../backend/src/modules/employees/application/knowledge-tools.ts) | 8 / 3 | [M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [backend/src/modules/employees/application/loop-state.ts](../../backend/src/modules/employees/application/loop-state.ts) | 3 / 5 | [M69](../../specs/069-m69/plan.md)、[M74](../../specs/074-m74/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M89](../../specs/089-m89/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/employees/application/memory-commands.ts](../../backend/src/modules/employees/application/memory-commands.ts) | 6 / 1 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/application/memory-tools.ts](../../backend/src/modules/employees/application/memory-tools.ts) | 8 / 3 | [M79](../../specs/079-m79/plan.md)、[M83](../../specs/083-m83/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/application/message-links.ts](../../backend/src/modules/employees/application/message-links.ts) | 1 / 5 | [M82](../../specs/082-m82/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/messages.ts](../../backend/src/modules/employees/application/messages.ts) | 9 / 2 | [M70](../../specs/070-m70/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/open-work.ts](../../backend/src/modules/employees/application/open-work.ts) | 7 / 1 | [M86](../../specs/086-m86/plan.md)、[M88](../../specs/088-m88/plan.md)、[M100](../../specs/100-m100/plan.md) |
| [backend/src/modules/employees/application/plan-journal.ts](../../backend/src/modules/employees/application/plan-journal.ts) | 4 / 3 | [M72](../../specs/072-m72/plan.md)、[M74](../../specs/074-m74/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [backend/src/modules/employees/application/plan-turn.ts](../../backend/src/modules/employees/application/plan-turn.ts) | 15 / 1 | [M71](../../specs/071-m71/plan.md)、[M83](../../specs/083-m83/plan.md)、[M89](../../specs/089-m89/plan.md)、[M90](../../specs/090-m90/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/employees/application/plan-work.ts](../../backend/src/modules/employees/application/plan-work.ts) | 4 / 5 | [M70](../../specs/070-m70/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/src/modules/employees/application/planner.ts](../../backend/src/modules/employees/application/planner.ts) | 1 / 0 | [M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/application/ports.ts](../../backend/src/modules/employees/application/ports.ts) | 11 / 23 | [M68](../../specs/068-m68/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/application/recovery-policy.ts](../../backend/src/modules/employees/application/recovery-policy.ts) | 10 / 3 | [M72](../../specs/072-m72/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [backend/src/modules/employees/application/recovery.ts](../../backend/src/modules/employees/application/recovery.ts) | 2 / 0 | [M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/employees/application/rework-tools.ts](../../backend/src/modules/employees/application/rework-tools.ts) | 6 / 3 | [M78](../../specs/078-m78/plan.md) |
| [backend/src/modules/employees/application/scheduler.ts](../../backend/src/modules/employees/application/scheduler.ts) | 22 / 1 | [M68](../../specs/068-m68/plan.md)、[M70](../../specs/070-m70/plan.md)、[M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md)、[M87](../../specs/087-m87/plan.md)、[M88](../../specs/088-m88/plan.md)、[M89](../../specs/089-m89/plan.md)、[M92](../../specs/092-m92/plan.md)、[M93](../../specs/093-m93/plan.md)、[M96](../../specs/096-m96/plan.md)、[M98](../../specs/098-m98/plan.md)、[M99](../../specs/099-m99/plan.md) |
| [backend/src/modules/employees/application/session-commands.ts](../../backend/src/modules/employees/application/session-commands.ts) | 3 / 1 | [M68](../../specs/068-m68/plan.md) |
| [backend/src/modules/employees/application/session-queue.ts](../../backend/src/modules/employees/application/session-queue.ts) | 0 / 1 | [M92](../../specs/092-m92/plan.md) |
| [backend/src/modules/employees/application/sessions.ts](../../backend/src/modules/employees/application/sessions.ts) | 4 / 15 | [M68](../../specs/068-m68/plan.md)、[M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md)、[M92](../../specs/092-m92/plan.md) |
| [backend/src/modules/employees/application/team-discovery.ts](../../backend/src/modules/employees/application/team-discovery.ts) | 8 / 2 | [M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M85](../../specs/085-m85/plan.md)、[M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/application/tool-directory.ts](../../backend/src/modules/employees/application/tool-directory.ts) | 3 / 1 | [M69](../../specs/069-m69/plan.md)、[M75](../../specs/075-m75/plan.md)、[M78](../../specs/078-m78/plan.md)、[M83](../../specs/083-m83/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/src/modules/employees/application/tools.ts](../../backend/src/modules/employees/application/tools.ts) | 1 / 0 | [M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/src/modules/employees/application/wake-clock.ts](../../backend/src/modules/employees/application/wake-clock.ts) | 2 / 1 | [M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/application/wake-journal.ts](../../backend/src/modules/employees/application/wake-journal.ts) | 4 / 1 | [M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/application/wake-queue.ts](../../backend/src/modules/employees/application/wake-queue.ts) | 4 / 5 | [M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md)、[M88](../../specs/088-m88/plan.md)、[M99](../../specs/099-m99/plan.md) |
| [backend/src/modules/employees/application/wake-tools.ts](../../backend/src/modules/employees/application/wake-tools.ts) | 6 / 3 | [M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/application/work-status.ts](../../backend/src/modules/employees/application/work-status.ts) | 9 / 2 | [M76](../../specs/076-m76/plan.md)、[M80](../../specs/080-m80/plan.md)、[M93](../../specs/093-m93/plan.md)、[M113](../../specs/113-m113/plan.md) |
| [backend/src/modules/employees/domain/communication.ts](../../backend/src/modules/employees/domain/communication.ts) | 1 / 6 | — |
| [backend/src/modules/employees/domain/continuation.ts](../../backend/src/modules/employees/domain/continuation.ts) | 3 / 3 | [M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md) |
| [backend/src/modules/employees/domain/decision.ts](../../backend/src/modules/employees/domain/decision.ts) | 3 / 3 | [M71](../../specs/071-m71/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/src/modules/employees/domain/delivery-review.ts](../../backend/src/modules/employees/domain/delivery-review.ts) | 5 / 8 | [M78](../../specs/078-m78/plan.md)、[M86](../../specs/086-m86/plan.md) |
| [backend/src/modules/employees/domain/dissent-status.ts](../../backend/src/modules/employees/domain/dissent-status.ts) | 1 / 3 | [M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/domain/experience.ts](../../backend/src/modules/employees/domain/experience.ts) | 2 / 3 | [M75](../../specs/075-m75/plan.md) |
| [backend/src/modules/employees/domain/line-sum.ts](../../backend/src/modules/employees/domain/line-sum.ts) | 1 / 1 | [M48](../../specs/048-m48/plan.md)、[M69](../../specs/069-m69/plan.md) |
| [backend/src/modules/employees/domain/negotiation.ts](../../backend/src/modules/employees/domain/negotiation.ts) | 1 / 1 | [M71](../../specs/071-m71/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/src/modules/employees/domain/orders.ts](../../backend/src/modules/employees/domain/orders.ts) | 9 / 11 | [M68](../../specs/068-m68/plan.md)、[M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M86](../../specs/086-m86/plan.md)、[M88](../../specs/088-m88/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/modules/employees/domain/rehearsal.ts](../../backend/src/modules/employees/domain/rehearsal.ts) | 3 / 1 | [M71](../../specs/071-m71/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md) |
| [backend/src/modules/employees/domain/schema.ts](../../backend/src/modules/employees/domain/schema.ts) | 1 / 32 | [M69](../../specs/069-m69/plan.md) |
| [backend/src/modules/employees/domain/session.ts](../../backend/src/modules/employees/domain/session.ts) | 0 / 10 | [M68](../../specs/068-m68/plan.md)、[M72](../../specs/072-m72/plan.md) |
| [backend/src/modules/employees/domain/tool-audit.ts](../../backend/src/modules/employees/domain/tool-audit.ts) | 3 / 2 | [M83](../../specs/083-m83/plan.md) |
| [backend/src/modules/employees/domain/tool-contract.ts](../../backend/src/modules/employees/domain/tool-contract.ts) | 2 / 4 | [M83](../../specs/083-m83/plan.md) |
| [backend/src/modules/employees/domain/turns.ts](../../backend/src/modules/employees/domain/turns.ts) | 3 / 33 | [M17](../../specs/017-m17/plan.md)、[M68](../../specs/068-m68/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md) |
| [backend/src/modules/employees/domain/types.ts](../../backend/src/modules/employees/domain/types.ts) | 3 / 57 | [M89](../../specs/089-m89/plan.md) |
| [backend/src/modules/employees/domain/validation.ts](../../backend/src/modules/employees/domain/validation.ts) | 1 / 9 | [M68](../../specs/068-m68/plan.md) |
| [backend/src/modules/employees/domain/work-status.ts](../../backend/src/modules/employees/domain/work-status.ts) | 4 / 6 | [M76](../../specs/076-m76/plan.md)、[M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M82](../../specs/082-m82/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md)、[M89](../../specs/089-m89/plan.md)、[M93](../../specs/093-m93/plan.md)、[M117](../../specs/117-m117/plan.md) |
| [backend/src/modules/employees/model-ports.ts](../../backend/src/modules/employees/model-ports.ts) | 7 / 14 | [M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/employees/planner.ts](../../backend/src/modules/employees/planner.ts) | 3 / 2 | [M71](../../specs/071-m71/plan.md) |
| [backend/src/modules/employees/repository.ts](../../backend/src/modules/employees/repository.ts) | 13 / 4 | [M68](../../specs/068-m68/plan.md)、[M72](../../specs/072-m72/plan.md) |
| [backend/src/modules/employees/runtime.ts](../../backend/src/modules/employees/runtime.ts) | 30 / 2 | [M68](../../specs/068-m68/plan.md)、[M69](../../specs/069-m69/plan.md)、[M71](../../specs/071-m71/plan.md)、[M72](../../specs/072-m72/plan.md)、[M73](../../specs/073-m73/plan.md)、[M74](../../specs/074-m74/plan.md)、[M75](../../specs/075-m75/plan.md)、[M76](../../specs/076-m76/plan.md)、[M78](../../specs/078-m78/plan.md)、[M79](../../specs/079-m79/plan.md)、[M80](../../specs/080-m80/plan.md)、[M82](../../specs/082-m82/plan.md)、[M83](../../specs/083-m83/plan.md)、[M84](../../specs/084-m84/plan.md)、[M86](../../specs/086-m86/plan.md)、[M87](../../specs/087-m87/plan.md)、[M93](../../specs/093-m93/plan.md)、[M96](../../specs/096-m96/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/employees/tool-runtime.ts](../../backend/src/modules/employees/tool-runtime.ts) | 4 / 2 | [M69](../../specs/069-m69/plan.md)、[M95](../../specs/095-m95/plan.md) |

## 后端 · 值班 · 27

值班任务、团队、日程、计量和共用账本。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/workforce/application/commands.ts](../../backend/src/modules/workforce/application/commands.ts) | 11 / 2 | — |
| [backend/src/modules/workforce/application/controller.ts](../../backend/src/modules/workforce/application/controller.ts) | 4 / 1 | [M80](../../specs/080-m80/plan.md) |
| [backend/src/modules/workforce/application/dispatch.ts](../../backend/src/modules/workforce/application/dispatch.ts) | 3 / 3 | [M5](../../specs/005-m05/plan.md)、[M7](../../specs/007-m07/plan.md)、[M12](../../specs/012-m12/plan.md) |
| [backend/src/modules/workforce/application/duty-service.ts](../../backend/src/modules/workforce/application/duty-service.ts) | 15 / 1 | [M80](../../specs/080-m80/plan.md)、[M94](../../specs/094-m94/plan.md) |
| [backend/src/modules/workforce/application/duty.ts](../../backend/src/modules/workforce/application/duty.ts) | 1 / 0 | [M5](../../specs/005-m05/plan.md)、[M7](../../specs/007-m07/plan.md)、[M11](../../specs/011-m11/plan.md)、[M16](../../specs/016-m16/plan.md)、[M30](../../specs/030-m30/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/src/modules/workforce/application/failure.ts](../../backend/src/modules/workforce/application/failure.ts) | 2 / 2 | — |
| [backend/src/modules/workforce/application/history.ts](../../backend/src/modules/workforce/application/history.ts) | 4 / 1 | [M5](../../specs/005-m05/plan.md) |
| [backend/src/modules/workforce/application/phase.ts](../../backend/src/modules/workforce/application/phase.ts) | 11 / 1 | — |
| [backend/src/modules/workforce/application/recurring.ts](../../backend/src/modules/workforce/application/recurring.ts) | 10 / 1 | [M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [backend/src/modules/workforce/application/runtime.ts](../../backend/src/modules/workforce/application/runtime.ts) | 5 / 4 | [M80](../../specs/080-m80/plan.md) |
| [backend/src/modules/workforce/application/schedule-ports.ts](../../backend/src/modules/workforce/application/schedule-ports.ts) | 3 / 3 | — |
| [backend/src/modules/workforce/application/schedule.ts](../../backend/src/modules/workforce/application/schedule.ts) | 8 / 2 | [M12](../../specs/012-m12/plan.md)、[M35](../../specs/035-m35/plan.md)、[M81](../../specs/081-m81/plan.md) |
| [backend/src/modules/workforce/application/session-grant.ts](../../backend/src/modules/workforce/application/session-grant.ts) | 1 / 4 | — |
| [backend/src/modules/workforce/application/teams.ts](../../backend/src/modules/workforce/application/teams.ts) | 11 / 2 | [M29](../../specs/029-m29/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [backend/src/modules/workforce/application/validation.ts](../../backend/src/modules/workforce/application/validation.ts) | 6 / 8 | [M5](../../specs/005-m05/plan.md)、[M68](../../specs/068-m68/plan.md) |
| [backend/src/modules/workforce/application/work-status.ts](../../backend/src/modules/workforce/application/work-status.ts) | 6 / 1 | [M76](../../specs/076-m76/plan.md) |
| [backend/src/modules/workforce/contracts.ts](../../backend/src/modules/workforce/contracts.ts) | 2 / 16 | — |
| [backend/src/modules/workforce/domain/budget.ts](../../backend/src/modules/workforce/domain/budget.ts) | 1 / 8 | [M5](../../specs/005-m05/plan.md) |
| [backend/src/modules/workforce/domain/receipt.ts](../../backend/src/modules/workforce/domain/receipt.ts) | 1 / 18 | — |
| [backend/src/modules/workforce/domain/schedule.ts](../../backend/src/modules/workforce/domain/schedule.ts) | 1 / 2 | — |
| [backend/src/modules/workforce/index.ts](../../backend/src/modules/workforce/index.ts) | 12 / 3 | [M80](../../specs/080-m80/plan.md)、[M87](../../specs/087-m87/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/modules/workforce/persistence/ledger.ts](../../backend/src/modules/workforce/persistence/ledger.ts) | 10 / 1 | [M5](../../specs/005-m05/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/modules/workforce/persistence/postgres.ts](../../backend/src/modules/workforce/persistence/postgres.ts) | 3 / 3 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/modules/workforce/persistence/repositories.ts](../../backend/src/modules/workforce/persistence/repositories.ts) | 5 / 1 | — |
| [backend/src/modules/workforce/persistence/rows.ts](../../backend/src/modules/workforce/persistence/rows.ts) | 3 / 2 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/modules/workforce/persistence/work-status.ts](../../backend/src/modules/workforce/persistence/work-status.ts) | 3 / 1 | [M29](../../specs/029-m29/plan.md)、[M76](../../specs/076-m76/plan.md) |
| [backend/src/modules/workforce/ports.ts](../../backend/src/modules/workforce/ports.ts) | 9 / 13 | — |

## 后端 · 组织 · 46

组织权限、同步、租约、订阅和支付通知。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/organization/adapters/stripe.ts](../../backend/src/modules/organization/adapters/stripe.ts) | 3 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/application/billing.ts](../../backend/src/modules/organization/application/billing.ts) | 5 / 2 | [M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/application/collaboration-service.ts](../../backend/src/modules/organization/application/collaboration-service.ts) | 2 / 2 | — |
| [backend/src/modules/organization/application/collaboration.ts](../../backend/src/modules/organization/application/collaboration.ts) | 1 / 0 | [M41](../../specs/041-m41/plan.md) |
| [backend/src/modules/organization/application/dispatch.ts](../../backend/src/modules/organization/application/dispatch.ts) | 3 / 2 | [M60](../../specs/060-m60/plan.md) |
| [backend/src/modules/organization/application/enterprise-service.ts](../../backend/src/modules/organization/application/enterprise-service.ts) | 6 / 2 | — |
| [backend/src/modules/organization/application/enterprise.ts](../../backend/src/modules/organization/application/enterprise.ts) | 1 / 0 | [M59](../../specs/059-m59/plan.md)、[M60](../../specs/060-m60/plan.md)、[M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/application/hub.ts](../../backend/src/modules/organization/application/hub.ts) | 1 / 0 | [M22](../../specs/022-m22/plan.md) |
| [backend/src/modules/organization/application/inspection-service.ts](../../backend/src/modules/organization/application/inspection-service.ts) | 2 / 1 | — |
| [backend/src/modules/organization/application/job-service.ts](../../backend/src/modules/organization/application/job-service.ts) | 3 / 2 | — |
| [backend/src/modules/organization/application/jobs.ts](../../backend/src/modules/organization/application/jobs.ts) | 1 / 0 | [M40](../../specs/040-m40/plan.md) |
| [backend/src/modules/organization/application/membership.ts](../../backend/src/modules/organization/application/membership.ts) | 1 / 2 | [M59](../../specs/059-m59/plan.md) |
| [backend/src/modules/organization/application/payment-events.ts](../../backend/src/modules/organization/application/payment-events.ts) | 1 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/application/sessions.ts](../../backend/src/modules/organization/application/sessions.ts) | 1 / 3 | [M22](../../specs/022-m22/plan.md) |
| [backend/src/modules/organization/application/snapshots.ts](../../backend/src/modules/organization/application/snapshots.ts) | 3 / 2 | [M22](../../specs/022-m22/plan.md) |
| [backend/src/modules/organization/application/station.ts](../../backend/src/modules/organization/application/station.ts) | 1 / 0 | [M22](../../specs/022-m22/plan.md)、[M31](../../specs/031-m31/plan.md)、[M40](../../specs/040-m40/plan.md) |
| [backend/src/modules/organization/application/tenants.ts](../../backend/src/modules/organization/application/tenants.ts) | 1 / 0 | [M59](../../specs/059-m59/plan.md) |
| [backend/src/modules/organization/application/workers.ts](../../backend/src/modules/organization/application/workers.ts) | 2 / 0 | [M60](../../specs/060-m60/plan.md) |
| [backend/src/modules/organization/billing.ts](../../backend/src/modules/organization/billing.ts) | 6 / 2 | [M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/collaboration.ts](../../backend/src/modules/organization/collaboration.ts) | 4 / 2 | — |
| [backend/src/modules/organization/controllers/station.ts](../../backend/src/modules/organization/controllers/station.ts) | 6 / 1 | [M99](../../specs/099-m99/plan.md) |
| [backend/src/modules/organization/domain/billing.ts](../../backend/src/modules/organization/domain/billing.ts) | 1 / 5 | — |
| [backend/src/modules/organization/domain/cloud.ts](../../backend/src/modules/organization/domain/cloud.ts) | 0 / 19 | — |
| [backend/src/modules/organization/domain/collaboration.ts](../../backend/src/modules/organization/domain/collaboration.ts) | 1 / 3 | — |
| [backend/src/modules/organization/domain/dispatch.ts](../../backend/src/modules/organization/domain/dispatch.ts) | 2 / 6 | [M60](../../specs/060-m60/plan.md) |
| [backend/src/modules/organization/domain/inspection.ts](../../backend/src/modules/organization/domain/inspection.ts) | 1 / 2 | — |
| [backend/src/modules/organization/domain/jobs.ts](../../backend/src/modules/organization/domain/jobs.ts) | 0 / 3 | — |
| [backend/src/modules/organization/domain/membership.ts](../../backend/src/modules/organization/domain/membership.ts) | 2 / 9 | [M59](../../specs/059-m59/plan.md) |
| [backend/src/modules/organization/domain/snapshot.ts](../../backend/src/modules/organization/domain/snapshot.ts) | 1 / 2 | — |
| [backend/src/modules/organization/enterprise.ts](../../backend/src/modules/organization/enterprise.ts) | 7 / 2 | — |
| [backend/src/modules/organization/hub.ts](../../backend/src/modules/organization/hub.ts) | 5 / 2 | — |
| [backend/src/modules/organization/jobs.ts](../../backend/src/modules/organization/jobs.ts) | 5 / 2 | — |
| [backend/src/modules/organization/persistence/collaboration-store.ts](../../backend/src/modules/organization/persistence/collaboration-store.ts) | 3 / 1 | — |
| [backend/src/modules/organization/persistence/inspection-store.ts](../../backend/src/modules/organization/persistence/inspection-store.ts) | 2 / 1 | — |
| [backend/src/modules/organization/persistence/job-store.ts](../../backend/src/modules/organization/persistence/job-store.ts) | 3 / 1 | — |
| [backend/src/modules/organization/persistence/ledger-store.ts](../../backend/src/modules/organization/persistence/ledger-store.ts) | 3 / 1 | [M61](../../specs/061-m61/plan.md) |
| [backend/src/modules/organization/persistence/membership-store.ts](../../backend/src/modules/organization/persistence/membership-store.ts) | 3 / 1 | [M59](../../specs/059-m59/plan.md) |
| [backend/src/modules/organization/persistence/queue-store.ts](../../backend/src/modules/organization/persistence/queue-store.ts) | 3 / 1 | [M60](../../specs/060-m60/plan.md) |
| [backend/src/modules/organization/persistence/schema.ts](../../backend/src/modules/organization/persistence/schema.ts) | 1 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/modules/organization/persistence/session-store.ts](../../backend/src/modules/organization/persistence/session-store.ts) | 3 / 1 | — |
| [backend/src/modules/organization/persistence/snapshot-store.ts](../../backend/src/modules/organization/persistence/snapshot-store.ts) | 4 / 1 | [M22](../../specs/022-m22/plan.md) |
| [backend/src/modules/organization/persistence/station.ts](../../backend/src/modules/organization/persistence/station.ts) | 3 / 2 | [M59](../../specs/059-m59/plan.md) |
| [backend/src/modules/organization/persistence/transaction.ts](../../backend/src/modules/organization/persistence/transaction.ts) | 1 / 8 | — |
| [backend/src/modules/organization/station.ts](../../backend/src/modules/organization/station.ts) | 12 / 2 | — |
| [backend/src/modules/organization/tenants.ts](../../backend/src/modules/organization/tenants.ts) | 3 / 2 | — |
| [backend/src/modules/organization/workers.ts](../../backend/src/modules/organization/workers.ts) | 4 / 2 | — |

## 后端 · 工具 · 20

连接器、桌面、工作区、浏览器和运行环境。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/modules/tools/application/delivery.ts](../../backend/src/modules/tools/application/delivery.ts) | 0 / 3 | [M97](../../specs/097-m97/plan.md) |
| [backend/src/modules/tools/application/workspace.ts](../../backend/src/modules/tools/application/workspace.ts) | 1 / 2 | — |
| [backend/src/modules/tools/browser-port.ts](../../backend/src/modules/tools/browser-port.ts) | 0 / 2 | — |
| [backend/src/modules/tools/browser.ts](../../backend/src/modules/tools/browser.ts) | 3 / 3 | [M49](../../specs/049-m49/plan.md)、[M96](../../specs/096-m96/plan.md) |
| [backend/src/modules/tools/delivery-store.ts](../../backend/src/modules/tools/delivery-store.ts) | 1 / 1 | [M97](../../specs/097-m97/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [backend/src/modules/tools/delivery.ts](../../backend/src/modules/tools/delivery.ts) | 7 / 1 | [M37](../../specs/037-m37/plan.md)、[M97](../../specs/097-m97/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [backend/src/modules/tools/desktop.ts](../../backend/src/modules/tools/desktop.ts) | 2 / 2 | [M58](../../specs/058-m58/plan.md)、[M96](../../specs/096-m96/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/modules/tools/embeddings.ts](../../backend/src/modules/tools/embeddings.ts) | 3 / 1 | [M38](../../specs/038-m38/plan.md) |
| [backend/src/modules/tools/enterprise.ts](../../backend/src/modules/tools/enterprise.ts) | 3 / 1 | [M97](../../specs/097-m97/plan.md) |
| [backend/src/modules/tools/input.ts](../../backend/src/modules/tools/input.ts) | 0 / 15 | — |
| [backend/src/modules/tools/local-adapters.ts](../../backend/src/modules/tools/local-adapters.ts) | 1 / 5 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/modules/tools/preview-tickets.ts](../../backend/src/modules/tools/preview-tickets.ts) | 0 / 3 | [M69](../../specs/069-m69/plan.md) |
| [backend/src/modules/tools/recipes.ts](../../backend/src/modules/tools/recipes.ts) | 1 / 1 | [M44](../../specs/044-m44/plan.md) |
| [backend/src/modules/tools/registry.ts](../../backend/src/modules/tools/registry.ts) | 5 / 3 | [M14](../../specs/014-m14/plan.md)、[M32](../../specs/032-m32/plan.md)、[M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md) |
| [backend/src/modules/tools/research.ts](../../backend/src/modules/tools/research.ts) | 1 / 1 | [M36](../../specs/036-m36/plan.md) |
| [backend/src/modules/tools/runtime.ts](../../backend/src/modules/tools/runtime.ts) | 1 / 2 | [M44](../../specs/044-m44/plan.md)、[M96](../../specs/096-m96/plan.md) |
| [backend/src/modules/tools/sandbox.ts](../../backend/src/modules/tools/sandbox.ts) | 5 / 1 | [M96](../../specs/096-m96/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [backend/src/modules/tools/window.ts](../../backend/src/modules/tools/window.ts) | 3 / 1 | [M49](../../specs/049-m49/plan.md) |
| [backend/src/modules/tools/workspace-store.ts](../../backend/src/modules/tools/workspace-store.ts) | 3 / 1 | [M50](../../specs/050-m50/plan.md)、[M85](../../specs/085-m85/plan.md) |
| [backend/src/modules/tools/workspace.ts](../../backend/src/modules/tools/workspace.ts) | 3 / 1 | [M50](../../specs/050-m50/plan.md) |

## 后端 · 存储和资源接口 · 18

数据库连接、版本、调度队列、检索与临时对象。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/infrastructure/observability/monitor.ts](../../backend/src/infrastructure/observability/monitor.ts) | 0 / 1 | [M93](../../specs/093-m93/plan.md) |
| [backend/src/infrastructure/ports/contract.ts](../../backend/src/infrastructure/ports/contract.ts) | 0 / 2 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/infrastructure/ports/in-process.ts](../../backend/src/infrastructure/ports/in-process.ts) | 1 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/infrastructure/ports/index.ts](../../backend/src/infrastructure/ports/index.ts) | 2 / 1 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/infrastructure/storage/config.ts](../../backend/src/infrastructure/storage/config.ts) | 0 / 5 | [M79.5](../../specs/079-m79.5/plan.md)、[M91](../../specs/091-m91/plan.md) |
| [backend/src/infrastructure/storage/database.ts](../../backend/src/infrastructure/storage/database.ts) | 0 / 40 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md)、[M91](../../specs/091-m91/plan.md) |
| [backend/src/infrastructure/storage/desktop-files.ts](../../backend/src/infrastructure/storage/desktop-files.ts) | 1 / 2 | [M112](../../specs/112-m112/plan.md) |
| [backend/src/infrastructure/storage/desktop-workspace.ts](../../backend/src/infrastructure/storage/desktop-workspace.ts) | 2 / 1 | [M112](../../specs/112-m112/plan.md)、[M113](../../specs/113-m113/plan.md) |
| [backend/src/infrastructure/storage/model-connections.ts](../../backend/src/infrastructure/storage/model-connections.ts) | 1 / 2 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/infrastructure/storage/pg.d.ts](../../backend/src/infrastructure/storage/pg.d.ts) | 0 / 0 | — |
| [backend/src/infrastructure/storage/pinned-session.ts](../../backend/src/infrastructure/storage/pinned-session.ts) | 1 / 1 | [M91](../../specs/091-m91/plan.md) |
| [backend/src/infrastructure/storage/postgres.ts](../../backend/src/infrastructure/storage/postgres.ts) | 3 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M91](../../specs/091-m91/plan.md) |
| [backend/src/infrastructure/storage/sqlite-version.ts](../../backend/src/infrastructure/storage/sqlite-version.ts) | 1 / 3 | [M79.5](../../specs/079-m79.5/plan.md)、[M85](../../specs/085-m85/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [backend/src/infrastructure/updates/desktop-updates.ts](../../backend/src/infrastructure/updates/desktop-updates.ts) | 1 / 2 | [M115](../../specs/115-m115/plan.md) |
| [backend/src/infrastructure/updates/distribution-files.ts](../../backend/src/infrastructure/updates/distribution-files.ts) | 3 / 1 | [M116](../../specs/116-m116/plan.md) |
| [backend/src/infrastructure/updates/manifest.ts](../../backend/src/infrastructure/updates/manifest.ts) | 1 / 6 | [M115](../../specs/115-m115/plan.md)、[M116](../../specs/116-m116/plan.md) |
| [backend/src/infrastructure/updates/platform.ts](../../backend/src/infrastructure/updates/platform.ts) | 1 / 1 | [M115](../../specs/115-m115/plan.md) |
| [backend/src/infrastructure/updates/probe.ts](../../backend/src/infrastructure/updates/probe.ts) | 2 / 1 | [M116](../../specs/116-m116/plan.md) |

## 后端 · 启动与用例装配 · 49

资源生命周期、用例分派及模型适配。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [backend/src/actions.ts](../../backend/src/actions.ts) | 15 / 2 | — |
| [backend/src/application/actions.ts](../../backend/src/application/actions.ts) | 1 / 0 | — |
| [backend/src/application/command-handlers.ts](../../backend/src/application/command-handlers.ts) | 5 / 1 | [M80](../../specs/080-m80/plan.md)、[M99](../../specs/099-m99/plan.md) |
| [backend/src/application/device-work.ts](../../backend/src/application/device-work.ts) | 5 / 1 | [M99](../../specs/099-m99/plan.md) |
| [backend/src/application/gateway-ports.ts](../../backend/src/application/gateway-ports.ts) | 6 / 17 | [M86](../../specs/086-m86/plan.md) |
| [backend/src/application/generation-policy.ts](../../backend/src/application/generation-policy.ts) | 4 / 6 | [M33](../../specs/033-m33/plan.md)、[M106](../../specs/106-m106/plan.md) |
| [backend/src/application/generation.ts](../../backend/src/application/generation.ts) | 2 / 0 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/application/model-connections.ts](../../backend/src/application/model-connections.ts) | 3 / 3 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/application/model-provider.ts](../../backend/src/application/model-provider.ts) | 1 / 11 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/application/open-apps.ts](../../backend/src/application/open-apps.ts) | 4 / 2 | [M100](../../specs/100-m100/plan.md) |
| [backend/src/application/open-work.ts](../../backend/src/application/open-work.ts) | 6 / 5 | [M86](../../specs/086-m86/plan.md)、[M100](../../specs/100-m100/plan.md) |
| [backend/src/bootstrap/desktop-activity.ts](../../backend/src/bootstrap/desktop-activity.ts) | 2 / 1 | [M113](../../specs/113-m113/plan.md)、[M114](../../specs/114-m114/plan.md) |
| [backend/src/bootstrap/desktop-channel.ts](../../backend/src/bootstrap/desktop-channel.ts) | 4 / 1 | [M111](../../specs/111-m111/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/bootstrap/desktop-runtime.ts](../../backend/src/bootstrap/desktop-runtime.ts) | 12 / 1 | [M112](../../specs/112-m112/plan.md)、[M113](../../specs/113-m113/plan.md)、[M115](../../specs/115-m115/plan.md) |
| [backend/src/bootstrap/desktop.ts](../../backend/src/bootstrap/desktop.ts) | 2 / 0 | [M111](../../specs/111-m111/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/bootstrap/diagnostics.ts](../../backend/src/bootstrap/diagnostics.ts) | 3 / 2 | [M92](../../specs/092-m92/plan.md)、[M93](../../specs/093-m93/plan.md) |
| [backend/src/bootstrap/distribution.ts](../../backend/src/bootstrap/distribution.ts) | 5 / 0 | [M116](../../specs/116-m116/plan.md) |
| [backend/src/bootstrap/handler.ts](../../backend/src/bootstrap/handler.ts) | 4 / 2 | — |
| [backend/src/bootstrap/open-apps.ts](../../backend/src/bootstrap/open-apps.ts) | 2 / 2 | [M100](../../specs/100-m100/plan.md) |
| [backend/src/bootstrap/postgres-services.ts](../../backend/src/bootstrap/postgres-services.ts) | 9 / 1 | [M79.5](../../specs/079-m79.5/plan.md)、[M86](../../specs/086-m86/plan.md)、[M91](../../specs/091-m91/plan.md)、[M93](../../specs/093-m93/plan.md)、[M98](../../specs/098-m98/plan.md) |
| [backend/src/bootstrap/service-worker.ts](../../backend/src/bootstrap/service-worker.ts) | 7 / 0 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/bootstrap/services.ts](../../backend/src/bootstrap/services.ts) | 12 / 2 | [M72](../../specs/072-m72/plan.md)、[M79.5](../../specs/079-m79.5/plan.md)、[M80](../../specs/080-m80/plan.md)、[M86](../../specs/086-m86/plan.md)、[M100](../../specs/100-m100/plan.md)、[M111](../../specs/111-m111/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/bootstrap/station-settings.ts](../../backend/src/bootstrap/station-settings.ts) | 3 / 1 | [M31](../../specs/031-m31/plan.md)、[M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/bootstrap/wiring.ts](../../backend/src/bootstrap/wiring.ts) | 9 / 2 | [M68](../../specs/068-m68/plan.md)、[M79.5](../../specs/079-m79.5/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M92](../../specs/092-m92/plan.md)、[M93](../../specs/093-m93/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [backend/src/bootstrap/worker-protocol.ts](../../backend/src/bootstrap/worker-protocol.ts) | 4 / 2 | [M79.5](../../specs/079-m79.5/plan.md) |
| [backend/src/generation.ts](../../backend/src/generation.ts) | 4 / 4 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/modules/distribution/protocol.ts](../../backend/src/modules/distribution/protocol.ts) | 1 / 5 | [M116](../../specs/116-m116/plan.md) |
| [backend/src/modules/distribution/service.ts](../../backend/src/modules/distribution/service.ts) | 2 / 3 | [M116](../../specs/116-m116/plan.md) |
| [backend/src/modules/knowledge/adapters/sqlite.ts](../../backend/src/modules/knowledge/adapters/sqlite.ts) | 2 / 2 | [M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [backend/src/modules/knowledge/application/catalog.ts](../../backend/src/modules/knowledge/application/catalog.ts) | 2 / 4 | [M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [backend/src/modules/knowledge/application/operator.ts](../../backend/src/modules/knowledge/application/operator.ts) | 2 / 2 | [M98](../../specs/098-m98/plan.md)、[M105](../../specs/105-m105/plan.md) |
| [backend/src/modules/knowledge/cli.ts](../../backend/src/modules/knowledge/cli.ts) | 2 / 0 | [M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/knowledge/domain/retrieval.ts](../../backend/src/modules/knowledge/domain/retrieval.ts) | 1 / 2 | [M98](../../specs/098-m98/plan.md) |
| [backend/src/modules/speech/controller.ts](../../backend/src/modules/speech/controller.ts) | 6 / 1 | [M9](../../specs/009-m09/plan.md) |
| [backend/src/modules/speech/delivery.ts](../../backend/src/modules/speech/delivery.ts) | 0 / 1 | [M9](../../specs/009-m09/plan.md) |
| [backend/src/modules/speech/kokoro.ts](../../backend/src/modules/speech/kokoro.ts) | 2 / 3 | [M9](../../specs/009-m09/plan.md) |
| [backend/src/modules/speech/mandarin.ts](../../backend/src/modules/speech/mandarin.ts) | 0 / 1 | — |
| [backend/src/modules/speech/openvoice.ts](../../backend/src/modules/speech/openvoice.ts) | 3 / 1 | [M9](../../specs/009-m09/plan.md) |
| [backend/src/modules/speech/recognition.ts](../../backend/src/modules/speech/recognition.ts) | 0 / 2 | [M9](../../specs/009-m09/plan.md) |
| [backend/src/modules/speech/service.ts](../../backend/src/modules/speech/service.ts) | 2 / 3 | — |
| [backend/src/modules/speech/spectrum.ts](../../backend/src/modules/speech/spectrum.ts) | 0 / 2 | — |
| [backend/src/modules/speech/zipformer.ts](../../backend/src/modules/speech/zipformer.ts) | 2 / 1 | — |
| [backend/src/providers/chat-completions.ts](../../backend/src/providers/chat-completions.ts) | 4 / 1 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/providers/gemini-fields.ts](../../backend/src/providers/gemini-fields.ts) | 2 / 1 | — |
| [backend/src/providers/model-routes.ts](../../backend/src/providers/model-routes.ts) | 2 / 12 | [M33](../../specs/033-m33/plan.md)、[M87](../../specs/087-m87/plan.md)、[M94](../../specs/094-m94/plan.md) |
| [backend/src/providers/protocols.ts](../../backend/src/providers/protocols.ts) | 4 / 2 | [M33](../../specs/033-m33/plan.md)、[M71](../../specs/071-m71/plan.md) |
| [backend/src/providers/response.ts](../../backend/src/providers/response.ts) | 2 / 7 | [M33](../../specs/033-m33/plan.md) |
| [backend/src/providers/settings.ts](../../backend/src/providers/settings.ts) | 2 / 6 | [M33](../../specs/033-m33/plan.md)、[M87](../../specs/087-m87/plan.md) |
| [backend/src/start.ts](../../backend/src/start.ts) | 7 / 0 | [M72](../../specs/072-m72/plan.md)、[M100](../../specs/100-m100/plan.md)、[M111](../../specs/111-m111/plan.md)、[M114](../../specs/114-m114/plan.md) |

## 共享 · 契约 · 17

路径、公开会话、材料、运行记录与引用。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/contracts/agent-runtime.ts](../../shared/contracts/agent-runtime.ts) | 0 / 59 | [M80](../../specs/080-m80/plan.md)、[M84](../../specs/084-m84/plan.md)、[M88](../../specs/088-m88/plan.md)、[M99](../../specs/099-m99/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [shared/contracts/api.ts](../../shared/contracts/api.ts) | 0 / 6 | [M86](../../specs/086-m86/plan.md)、[M111](../../specs/111-m111/plan.md) |
| [shared/contracts/bytes.ts](../../shared/contracts/bytes.ts) | 0 / 15 | [M33](../../specs/033-m33/plan.md) |
| [shared/contracts/company-assistant.ts](../../shared/contracts/company-assistant.ts) | 0 / 9 | [M101](../../specs/101-m101/plan.md)、[M105](../../specs/105-m105/plan.md)、[M106](../../specs/106-m106/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [shared/contracts/experience.ts](../../shared/contracts/experience.ts) | 0 / 5 | [M75](../../specs/075-m75/plan.md) |
| [shared/contracts/handoff.ts](../../shared/contracts/handoff.ts) | 0 / 15 | [M50](../../specs/050-m50/plan.md)、[M76](../../specs/076-m76/plan.md)、[M88](../../specs/088-m88/plan.md) |
| [shared/contracts/knowledge.ts](../../shared/contracts/knowledge.ts) | 0 / 2 | [M98](../../specs/098-m98/plan.md) |
| [shared/contracts/memory.ts](../../shared/contracts/memory.ts) | 0 / 12 | [M79](../../specs/079-m79/plan.md)、[M90](../../specs/090-m90/plan.md) |
| [shared/contracts/model-protocols.ts](../../shared/contracts/model-protocols.ts) | 0 / 10 | [M33](../../specs/033-m33/plan.md)、[M80](../../specs/080-m80/plan.md) |
| [shared/contracts/organization.ts](../../shared/contracts/organization.ts) | 0 / 2 | [M59](../../specs/059-m59/plan.md) |
| [shared/contracts/runtime/contracts.ts](../../shared/contracts/runtime/contracts.ts) | 5 / 7 | — |
| [shared/contracts/runtime/references.ts](../../shared/contracts/runtime/references.ts) | 3 / 4 | — |
| [shared/contracts/runtime/step-driver.ts](../../shared/contracts/runtime/step-driver.ts) | 0 / 2 | [M2](../../specs/002-m02/plan.md)、[M6](../../specs/006-m06/plan.md)、[M7](../../specs/007-m07/plan.md)、[M8](../../specs/008-m08/plan.md) |
| [shared/contracts/sandbox.ts](../../shared/contracts/sandbox.ts) | 0 / 7 | [M96](../../specs/096-m96/plan.md)、[M108](../../specs/108-m108/plan.md) |
| [shared/contracts/session.ts](../../shared/contracts/session.ts) | 0 / 2 | [M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md)、[M111](../../specs/111-m111/plan.md) |
| [shared/contracts/work-order.ts](../../shared/contracts/work-order.ts) | 0 / 27 | [M77](../../specs/077-m77/plan.md)、[M78](../../specs/078-m78/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M101](../../specs/101-m101/plan.md) |
| [shared/contracts/work-status.ts](../../shared/contracts/work-status.ts) | 1 / 30 | [M5](../../specs/005-m05/plan.md)、[M76](../../specs/076-m76/plan.md)、[M80](../../specs/080-m80/plan.md)、[M81](../../specs/081-m81/plan.md)、[M88](../../specs/088-m88/plan.md) |

## 共享 · 业务规则 · 62

状态转换、约束、输入校验和可注入的决策逻辑。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/domain/collaboration/access.ts](../../shared/domain/collaboration/access.ts) | 3 / 1 | [M13](../../specs/013-m13/plan.md) |
| [shared/domain/collaboration/meetings.ts](../../shared/domain/collaboration/meetings.ts) | 9 / 8 | [M16](../../specs/016-m16/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [shared/domain/collaboration/partnerships.ts](../../shared/domain/collaboration/partnerships.ts) | 7 / 5 | [M23](../../specs/023-m23/plan.md) |
| [shared/domain/collaboration/project.ts](../../shared/domain/collaboration/project.ts) | 6 / 52 | [M3](../../specs/003-m03/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [shared/domain/collaboration/teamwork.ts](../../shared/domain/collaboration/teamwork.ts) | 11 / 10 | [M13](../../specs/013-m13/plan.md)、[M26](../../specs/026-m26/plan.md) |
| [shared/domain/employees/agent.ts](../../shared/domain/employees/agent.ts) | 3 / 67 | [M8](../../specs/008-m08/plan.md)、[M15](../../specs/015-m15/plan.md)、[M16](../../specs/016-m16/plan.md) |
| [shared/domain/employees/decide.ts](../../shared/domain/employees/decide.ts) | 6 / 2 | [M8](../../specs/008-m08/plan.md) |
| [shared/domain/employees/models.ts](../../shared/domain/employees/models.ts) | 3 / 9 | [M33](../../specs/033-m33/plan.md) |
| [shared/domain/employees/operations.ts](../../shared/domain/employees/operations.ts) | 7 / 8 | [M12](../../specs/012-m12/plan.md)、[M81](../../specs/081-m81/plan.md)、[M107](../../specs/107-m107/plan.md) |
| [shared/domain/employees/pi.ts](../../shared/domain/employees/pi.ts) | 10 / 6 | [M2](../../specs/002-m02/plan.md)、[M6](../../specs/006-m06/plan.md)、[M7](../../specs/007-m07/plan.md)、[M8](../../specs/008-m08/plan.md)、[M30](../../specs/030-m30/plan.md)、[M57](../../specs/057-m57/plan.md)、[M68](../../specs/068-m68/plan.md) |
| [shared/domain/employees/plan.ts](../../shared/domain/employees/plan.ts) | 3 / 16 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/employees/runMission.ts](../../shared/domain/employees/runMission.ts) | 4 / 3 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/employees/scheduling.ts](../../shared/domain/employees/scheduling.ts) | 13 / 4 | [M35](../../specs/035-m35/plan.md) |
| [shared/domain/employees/supervision.ts](../../shared/domain/employees/supervision.ts) | 4 / 16 | [M11](../../specs/011-m11/plan.md)、[M13](../../specs/013-m13/plan.md) |
| [shared/domain/knowledge/audit.ts](../../shared/domain/knowledge/audit.ts) | 3 / 10 | [M6](../../specs/006-m06/plan.md) |
| [shared/domain/knowledge/learning.ts](../../shared/domain/knowledge/learning.ts) | 4 / 7 | [M46](../../specs/046-m46/plan.md) |
| [shared/domain/knowledge/library.ts](../../shared/domain/knowledge/library.ts) | 3 / 13 | [M15](../../specs/015-m15/plan.md)、[M38](../../specs/038-m38/plan.md)、[M54](../../specs/054-m54/plan.md) |
| [shared/domain/knowledge/memory.ts](../../shared/domain/knowledge/memory.ts) | 3 / 6 | [M34](../../specs/034-m34/plan.md) |
| [shared/domain/office/appearance.ts](../../shared/domain/office/appearance.ts) | 2 / 29 | [M1](../../specs/001-m01/plan.md)、[M9](../../specs/009-m09/plan.md) |
| [shared/domain/office/contour.ts](../../shared/domain/office/contour.ts) | 0 / 6 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/departments.ts](../../shared/domain/office/departments.ts) | 2 / 2 | [M101](../../specs/101-m101/plan.md) |
| [shared/domain/office/expansion.ts](../../shared/domain/office/expansion.ts) | 3 / 22 | [M21](../../specs/021-m21/plan.md) |
| [shared/domain/office/face.ts](../../shared/domain/office/face.ts) | 0 / 8 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/fittings.ts](../../shared/domain/office/fittings.ts) | 3 / 16 | [M10](../../specs/010-m10/plan.md) |
| [shared/domain/office/floor.ts](../../shared/domain/office/floor.ts) | 4 / 27 | [M9](../../specs/009-m09/plan.md)、[M10](../../specs/010-m10/plan.md)、[M21](../../specs/021-m21/plan.md) |
| [shared/domain/office/hiring.ts](../../shared/domain/office/hiring.ts) | 1 / 3 | [M106](../../specs/106-m106/plan.md) |
| [shared/domain/office/identity.ts](../../shared/domain/office/identity.ts) | 2 / 4 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/industries.ts](../../shared/domain/office/industries.ts) | 4 / 9 | [M25](../../specs/025-m25/plan.md) |
| [shared/domain/office/journal.ts](../../shared/domain/office/journal.ts) | 1 / 98 | — |
| [shared/domain/office/layout.ts](../../shared/domain/office/layout.ts) | 6 / 31 | [M10](../../specs/010-m10/plan.md)、[M17](../../specs/017-m17/plan.md) |
| [shared/domain/office/model.ts](../../shared/domain/office/model.ts) | 33 / 189 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/office/people.ts](../../shared/domain/office/people.ts) | 3 / 54 | [M7](../../specs/007-m07/plan.md) |
| [shared/domain/office/projectRooms.ts](../../shared/domain/office/projectRooms.ts) | 2 / 14 | [M21](../../specs/021-m21/plan.md) |
| [shared/domain/office/rooms.ts](../../shared/domain/office/rooms.ts) | 1 / 11 | [M9](../../specs/009-m09/plan.md) |
| [shared/domain/office/seating.ts](../../shared/domain/office/seating.ts) | 4 / 4 | [M9](../../specs/009-m09/plan.md) |
| [shared/domain/office/sessions.ts](../../shared/domain/office/sessions.ts) | 2 / 8 | — |
| [shared/domain/office/snapshot.ts](../../shared/domain/office/snapshot.ts) | 32 / 1 | [M1](../../specs/001-m01/plan.md)、[M28](../../specs/028-m28/plan.md)、[M106](../../specs/106-m106/plan.md)、[M112](../../specs/112-m112/plan.md) |
| [shared/domain/office/social.ts](../../shared/domain/office/social.ts) | 4 / 6 | [M20](../../specs/020-m20/plan.md) |
| [shared/domain/office/talent.ts](../../shared/domain/office/talent.ts) | 10 / 12 | [M17](../../specs/017-m17/plan.md)、[M24](../../specs/024-m24/plan.md)、[M34](../../specs/034-m34/plan.md)、[M102](../../specs/102-m102/plan.md)、[M106](../../specs/106-m106/plan.md) |
| [shared/domain/office/tasks.ts](../../shared/domain/office/tasks.ts) | 4 / 4 | [M1](../../specs/001-m01/plan.md) |
| [shared/domain/organization/finance.ts](../../shared/domain/organization/finance.ts) | 3 / 14 | [M19](../../specs/019-m19/plan.md)、[M109](../../specs/109-m109/plan.md) |
| [shared/domain/organization/marketplace.ts](../../shared/domain/organization/marketplace.ts) | 5 / 4 | [M24](../../specs/024-m24/plan.md) |
| [shared/domain/platform/backgroundTeams.ts](../../shared/domain/platform/backgroundTeams.ts) | 7 / 7 | [M13](../../specs/013-m13/plan.md)、[M27](../../specs/027-m27/plan.md)、[M29](../../specs/029-m29/plan.md)、[M35](../../specs/035-m35/plan.md) |
| [shared/domain/platform/brief.ts](../../shared/domain/platform/brief.ts) | 2 / 16 | [M43](../../specs/043-m43/plan.md) |
| [shared/domain/platform/persistentWorkspace-store.ts](../../shared/domain/platform/persistentWorkspace-store.ts) | 2 / 4 | [M50](../../specs/050-m50/plan.md) |
| [shared/domain/platform/work.ts](../../shared/domain/platform/work.ts) | 2 / 43 | [M2](../../specs/002-m02/plan.md) |
| [shared/domain/projects/deliveryProject.ts](../../shared/domain/projects/deliveryProject.ts) | 2 / 18 | [M63](../../specs/063-m63/plan.md)、[M64](../../specs/064-m64/plan.md)、[M65](../../specs/065-m65/plan.md)、[M67](../../specs/067-m67/plan.md) |
| [shared/domain/projects/desktop.ts](../../shared/domain/projects/desktop.ts) | 2 / 0 | — |
| [shared/domain/projects/desktopActions.ts](../../shared/domain/projects/desktopActions.ts) | 2 / 4 | [M58](../../specs/058-m58/plan.md)、[M66](../../specs/066-m66/plan.md)、[M97](../../specs/097-m97/plan.md) |
| [shared/domain/projects/diff.ts](../../shared/domain/projects/diff.ts) | 0 / 7 | [M4](../../specs/004-m04/plan.md)、[M65](../../specs/065-m65/plan.md) |
| [shared/domain/projects/documents.ts](../../shared/domain/projects/documents.ts) | 3 / 19 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/projects/documentsWrite.ts](../../shared/domain/projects/documentsWrite.ts) | 1 / 4 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/projects/fileVersions.ts](../../shared/domain/projects/fileVersions.ts) | 1 / 5 | [M4](../../specs/004-m04/plan.md) |
| [shared/domain/projects/launch.ts](../../shared/domain/projects/launch.ts) | 0 / 1 | — |
| [shared/domain/projects/procedures.ts](../../shared/domain/projects/procedures.ts) | 6 / 8 | [M27](../../specs/027-m27/plan.md) |
| [shared/domain/projects/retrospective.ts](../../shared/domain/projects/retrospective.ts) | 6 / 5 | [M26](../../specs/026-m26/plan.md)、[M34](../../specs/034-m34/plan.md) |
| [shared/domain/projects/review.ts](../../shared/domain/projects/review.ts) | 4 / 23 | [M4](../../specs/004-m04/plan.md)、[M18](../../specs/018-m18/plan.md)、[M26](../../specs/026-m26/plan.md) |
| [shared/domain/projects/tabular.ts](../../shared/domain/projects/tabular.ts) | 1 / 2 | [M18](../../specs/018-m18/plan.md) |
| [shared/domain/quality/modelCheck.ts](../../shared/domain/quality/modelCheck.ts) | 5 / 3 | [M30](../../specs/030-m30/plan.md) |
| [shared/domain/tools/recipe.ts](../../shared/domain/tools/recipe.ts) | 1 / 4 | [M44](../../specs/044-m44/plan.md) |
| [shared/domain/tools/runtime.ts](../../shared/domain/tools/runtime.ts) | 1 / 2 | [M44](../../specs/044-m44/plan.md) |
| [shared/domain/tools/skills.ts](../../shared/domain/tools/skills.ts) | 4 / 15 | [M14](../../specs/014-m14/plan.md)、[M24](../../specs/024-m24/plan.md)、[M69](../../specs/069-m69/plan.md)、[M83](../../specs/083-m83/plan.md)、[M103](../../specs/103-m103/plan.md) |

## 共享 · 执行 · 5

组合规则、交接、回执和任务执行。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [shared/application/autonomy.ts](../../shared/application/autonomy.ts) | 5 / 19 | [M118](../../specs/118-m118/plan.md) |
| [shared/application/dispatch.ts](../../shared/application/dispatch.ts) | 9 / 4 | [M4](../../specs/004-m04/plan.md)、[M5](../../specs/005-m05/plan.md) |
| [shared/application/duty.ts](../../shared/application/duty.ts) | 10 / 12 | [M5](../../specs/005-m05/plan.md)、[M12](../../specs/012-m12/plan.md)、[M19](../../specs/019-m19/plan.md)、[M29](../../specs/029-m29/plan.md)、[M57](../../specs/057-m57/plan.md)、[M109](../../specs/109-m109/plan.md) |
| [shared/application/execution.ts](../../shared/application/execution.ts) | 16 / 4 | [M5](../../specs/005-m05/plan.md)、[M69](../../specs/069-m69/plan.md) |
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
| [shared/plugins/m55-sdk.mjs](../../shared/plugins/m55-sdk.mjs) | 0 / 4 | [M55](../../specs/055-m55/plan.md)、[M69](../../specs/069-m69/plan.md)、[M95](../../specs/095-m95/plan.md) |

## 开放平台 · 客户端 · 1

封装 v1 请求、订阅、中止和错误，与平台内部模块隔离。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [sdk/consors.mjs](../../sdk/consors.mjs) | 0 / 2 | [M86](../../specs/086-m86/plan.md)、[M100](../../specs/100-m100/plan.md) |

## 开放平台 · 独立示例 · 2

从应用侧调用 SDK，展示人工确认和单项观察。

| 源文件 | 直接依赖 / 被引用 | 设计引用 |
| --- | ---: | --- |
| [examples/open-app.mjs](../../examples/open-app.mjs) | 1 / 0 | — |
| [examples/open-work.mjs](../../examples/open-work.mjs) | 1 / 0 | [M86](../../specs/086-m86/plan.md) |
