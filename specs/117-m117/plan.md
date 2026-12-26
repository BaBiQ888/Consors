# M117 三端日常界面精简

## 职责与边界

用户负责目标、授权与验收。员工依照当前任务、允许使用的工具和实际观察选择下一步。画面只呈现原有的接单、协作、待确认和交付状态。普通消息、切换视图、演示和查看成果都不会提交工作或批准操作。

## 入口与依赖

[Web 入口](../../frontend/app/main.tsx)和[桌面启动](../../desktop/web/start.ts)共用[办公室](../../frontend/app/OfficeShell.tsx)。Mac 与 Windows 保留各自菜单、托盘、后台、通知、文件和更新权限。沿用 M110 的四个入口和完整界面偏好，管理、诊断、搜索与手动操作依旧可达。与 M1、M4、M76、M81、M111、M114 联动。

## 数据与接口

- [状态投影](../../backend/src/modules/employees/domain/work-status.ts)仅为结束的员工根单增加可选 delivery，值为 pending、accepted、returned 或 none。[客户端](../../frontend/modules/employees/hooks/useWorkStatus.ts)核对来源、状态与根编号，不接收正文、凭据或验收版本。老服务未提供字段时沿用原单步骤，不能据此发起验收。
- [工作](../../frontend/modules/employees/views/WorkStatus.tsx)沿用每页 20 项的修订游标与原轮询上限。仅对当页分组。员工头顶小窗从[原入口](../../frontend/modules/employees/views/EntryWork.tsx)读取最近八单，按本人同一根编号及更新时间折叠已呈现的摘要，保留分项、较新摘要和费用。任一读取出错保留提示。统一刷新只触发读取。
- 从团队名单进入员工小窗后，档案、历史与进度切换时不挂载侧栏。历史先显示本人参与的项目与本地记录，再沿用本人工作状态查询。切换页签不提交工作，派工草稿按员工保留。[档案与历史复验](../../docs/acceptance/office-manager.md#员工档案和历史记录)
- [成果](../../frontend/app/views/CompanyResults.tsx)把当页根单和当前公司的本地文件交给[文件中心](../../frontend/modules/projects/views/FileCenter.tsx)按时间排序。已归档副本按来源、尝试编号和员工关联，保留文件阅读器与原单入口。其他同名稿件互不合并。翻页替换服务记录，保留筛选和本地文件。不后台扫描全部历史。
- [助手](../../frontend/modules/employees/views/CompanyAssistant.tsx)在总经理头顶展示选人和输入框，移除首次示例及偏好读写。费用提醒常显，模型接收方和授权说明按需展开。凭据仍在授权栏输入，附件单独选择。普通聊天设置保留原同意范围和清除入口。复制文字到任务草稿须用户主动点击，已填的目标不会被覆盖。

## 关键流程与设计取舍

无待办的已有团队默认展示完整场景，点击办公室或展开侧栏可找人和手动派工。空团队、待决策项目、存档风险、服务错误或待办可见，用户主动收起时尊重选择。演示入口移到高级管理，播放中仍可直接停止。工作在日常视图优先显示验收、预算、求助与待核对事项。经营工作台保留技术定位、页码和高级筛选。离线页只读本地结果并使用原可用操作。

## 异常与验证

读取失败不能显示为零待办，旧摘要禁止跳转，重试不重发外部动作。验收、退回、停止与外发沿用已有版本和授权检查。恢复原布局可切换完整界面。代码回退时还原本次改动并重新构建三端，无数据迁移。

[日常界面](../../tests/daily-surface.test.mjs)、[办公室兼容](../../tests/company-surface.test.mjs)、[原单验收和归档](../../tests/entry-private.test.mjs)、[工作读取](../../tests/work-status-desk.test.mjs)和[交稿状态](../../tests/work-status-harness.test.mjs)分模块执行。[证据与未覆盖项](../../docs/acceptance/M117-M117.md)。
