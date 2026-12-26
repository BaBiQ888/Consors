# M88 全入口自主执行与统一决策循环深化

[需求](spec.md) · [操作与回退](../../docs/M88.md) · [验收证据](../../docs/acceptance/M88-M88.md)

## 职责与边界

让用户在工作发生处确认目标、材料和授权，并在负责人主动等待时补回证据。使用同一客户端、公司和员工对应的长期会话，每单独立保留目标、工具授权、材料、版本和用量。平台掌握身份、预算、调度和回执。模型按最新观察决定行动。选择执行方式、展开表单或查看问题均不发起模型调用。

既有单次操作与本地工具保留独立授权。兼容请求不自动升级，审批、同事分项、未知外部回执、人工核账和已结束求助的续办仍由员工后台处理。SDK v1 继续限定应用身份及单名员工，不扩大其读写范围。

## 入口与依赖

- [服务能力](../../backend/src/http/page.ts)经[页面会话](../../shared/contracts/session.ts)和[传输层](../../frontend/infrastructure/transport/http.ts)进入[执行方式选择](../../frontend/modules/employees/views/EntryMode.tsx)。[个人工作](../../frontend/modules/employees/views/Delivery.tsx)、[团队](../../frontend/modules/collaboration/views/TeamworkPanel.tsx)、[群聊](../../frontend/modules/collaboration/views/Meeting.tsx)、[会议](../../frontend/modules/collaboration/views/MeetingsPanel.tsx)和[返工](../../frontend/modules/projects/views/RevisionForm.tsx)保留各自的业务输入和采用条件。
- [目标派工](../../frontend/modules/employees/views/Mission.tsx)和[主管托管](../../frontend/modules/employees/views/SupervisorPanel.tsx)经[参与范围](../../frontend/modules/employees/application/goalScope.ts)、[归档入口](../../frontend/modules/employees/views/EntryArchive.tsx)接入[本单授权](../../frontend/modules/employees/views/EntryConsent.tsx)。[周期计划](../../frontend/modules/employees/views/AutonomousSchedules.tsx)仍由[定时服务](../../backend/src/modules/workforce/application/recurring.ts)创建工作。
- [工作卡](../../frontend/modules/employees/views/EntryWork.tsx)按需展示[补证视图](../../frontend/modules/employees/views/EntryFeedback.tsx)。[回执校验](../../frontend/modules/employees/hooks/entryFeedback.ts)通过[运行时契约](../../shared/contracts/agent-runtime.ts)调用[员工命令](../../backend/src/modules/employees/application/commands.ts)。[原入口补证](../../backend/src/modules/employees/application/entry-feedback.ts)和[应用命令](../../backend/src/modules/employees/application/open-work.ts)共用[等待队列](../../backend/src/modules/employees/application/wake-queue.ts)的资格检查和收件规则。

## 办公室交互（0.98.0）

[场景](../../frontend/modules/office/application/office.ts)提供人物和工位命中检测。普通模式下由[手势控制器](../../frontend/app/hooks/useOfficeInteraction.ts)区分轻点和超过阈值的拖放，优先识别可见姓名牌或员工行，只有指针在画布上时才取三维对象。空地平移、装修移动家具和规划视图保持原路。释放到无效目标、失去捕获、按 Esc 或离开页面均清除拖动提示。下拉选择和文件选择提供同等的非拖放路径。

[工作便签](../../frontend/app/views/OfficeNote.tsx)在内存中区分未分配便签与每位员工的草稿。切换公司时清理，员工离岗时移除其草稿。文件读取复用[私聊校验](../../frontend/modules/employees/application/readMaterial.ts)，每次一份 UTF-8 文本或 Markdown，最多 30,000 字，先检查字节上限。异步读取完成须复核公司、页面、在岗状态与原稿，拒绝过期结果。文件只进入本地草稿，自主工作勾选附带后还需满足 12,000 字上限。

1. 点击员工或交便签只选负责人。将甲拖到乙身上预选甲负责、乙可协作，员工身份、长期会话和工位不变。协作决定仍由员工基于状态作出。
2. 选择核对后挂载已有的[授权表单](../../frontend/modules/employees/views/EntryConsent.tsx)，来源为 `private` 与负责人编号。员工配置、模型路由、工具、费用、资料和同事范围在此核对。返回修改或切换对象销毁授权。仅收到本次提交的明确回执才清除当前自主草稿。核对历史未知回执不清空新稿。
3. 仅选中的员工读取私聊来源近期工作。补证、停止、验收、另存仍走[原入口](../../frontend/modules/employees/views/EntryWork.tsx)。用户展开跨入口状态后才按员工编号分页读取，收起时停止刷新。办公室任务历史每次追加六条。
4. [工作台概览](../../frontend/app/workbench/WorkbenchHome.tsx)最多列三条本地待处理任务与六名员工。头像和任务回到办公室。管理模块通过常用入口、可搜索目录或窄屏选择器进入。切换离开已有草稿的保护仍由工作台控制器处理。

不新增后端命令、表、外键、文件副本或常驻轮询。详见[按模块复验和回退](../../docs/acceptance/office-interactions.md)。

## 正式工作入口（0.99.0）

- 办公室、工作台、员工、项目、协作、知识、工具、组织与质量页面按业务名称展示。工程编号仅用于路由、样式、规范和检查。新建表单只接收用户输入、已选资料和业务上下文，合成数据经测试工具输入。保留真实环境与付款提示、已有回执和历史来源。
- [员工授权](../../frontend/modules/employees/views/EntryConsent.tsx)与[自主派工](../../frontend/modules/employees/views/HarnessDesk.tsx)共用[内部保护值](../../frontend/modules/employees/application/executionPolicy.ts)。沿用现有契约最大值 24，负责人和协作者共享。账户额度、用户停止、超时及终态可以提前结束。不得为了凑满次数继续调用，也不在耗尽后自动重发。既有计划和 SDK 请求保留原配置。会议、本地工具及工作流保留各自的内部保护。
- 用户看到当前工作、等待原因、所需输入和下一步。状态卡不显示自主单的轮次进度，交付数量、费用和真实业务日程仍可见。切换入口不改变员工会话、任务归属、审批和预算。不增加表、存档字段、外部请求或轮询。
- [模块验收与回退](../../docs/acceptance/office-production.md)覆盖手填资料、无授权不提交、多人分工、停止、文件追溯与旧回执。

## 员工头顶的操作与聊天（0.100.0）

总经理的姓名牌与三维人物共用头顶菜单，提供聊天和交代工作。人物命中携带类型，拖放只接受在岗名册员工。直接点总经理打开聊天，按键操作沿用员工菜单的焦点和退出逻辑。没有模型时仍可从聊天窗口进入手动派工。展开[头顶小窗](../../frontend/app/views/ManagerPanel.tsx)时只抑制总经理自己的重复悬停菜单，保留其他员工的菜单。收起时保留输入，关闭时将焦点交回可见名牌。[总经理复验](../../docs/acceptance/office-manager.md)

- [小窗](../../frontend/app/views/HeadPanels.tsx)复用[员工互动](../../frontend/app/views/EmployeePage.tsx)和原交付单。当前公司最多同时展示一个总经理和一个员工。点其他员工按编号更换内容，复用本人聊天与派工草稿。收起时卸载聊天和进度，保留原任务编辑区，展开不会再次弹出选文件框。窄屏自动收起另一张卡片。关闭小窗恢复名牌焦点。见[复验](../../docs/acceptance/office-manager.md#员工头顶小窗)。
- 「更多操作」中的员工档案、编辑档案和任务记录与小窗页签共用同一导航。记录按本人参与关系筛选，任务每次追加六条。详情复用[任务](../../frontend/app/views/TaskPage.tsx)和[协作项目](../../frontend/app/views/MeetingPage.tsx)视图，沿用原记录编号和操作权限。返回或按 Esc 恢复列表滚动位置，收起保留当前详情，换人或换页清除详情。独立项目入口保持原导航。见[档案与历史复验](../../docs/acceptance/office-manager.md#员工档案和历史记录)。
- [头顶菜单](../../frontend/app/views/HeadActions.tsx)读取场景命中或姓名牌位置，短暂停留才展示。卡片按可用高度翻转并限制在屏幕内，记录首次命中的姓名牌矩形，员工走动时保持按钮位置。指针仍在原矩形内时从姓名牌移到画布也不关闭。指针进入菜单取消延时关闭，离开、滚轮、Esc、切换公司和进入布局模式清除计时器与事件。拖动独立于点选和悬停。触屏轻点、键盘向下键和空格可操作相同按钮。
- 员工小窗展开时，悬停本人不再打开菜单。键盘或触屏主动打开本人菜单时暂时隐藏小窗，保留已挂载的表单与草稿。菜单打开或内容变化时检查可见小窗，优先在姓名牌上方显示，受阻时尝试下方。两侧都放不下时沿用空间较大的一侧，仍可能遮挡其他人的小窗。见[遮挡复验](../../docs/acceptance/office-manager.md#员工菜单遮挡小窗)。
- [场景控制器](../../frontend/app/hooks/useScene.ts)按所选员工路由聊天、派工、找同事、交资料、查看进度、待办与档案等入口。选中员工本身不花费额度。便签或材料只进入工作草稿。用户可单独打开[聊天](../../frontend/modules/employees/views/StaffChat.tsx)，普通问候无需订单、文件或工具授权。原自主工作单继续单独确认。
- 发送消息是对当前员工的一次模型授权。沿用[既有员工会话与计量](../068-m68/plan.md)。聊天不执行工具，不在后台创建自主任务。没有可用次数、权限或模型时，所有输入均保留在草稿，问候也不例外。预算入口直达公司额度页。调额不重放消息，已发请求不因失败切换为本机回复。
- [集成检查](../../docs/acceptance/office-chat.md)包含员工切换、中文输入、悬停到面板、原有便签拖放、同人防重、异人并行、计费、停止和回执不明。

## 数据与接口

本机服务声明 `entryWork: 1` 和 `entryFeedback: 1`，旧页面可忽略新增能力。来源按[类型定义](../../shared/contracts/handoff.ts)和[来源校验](../../shared/contracts/work-status.ts)扩展 `mission`、`delegate`。[接单规则](../../backend/src/modules/employees/domain/orders.ts)要求这两类来源有版本且来源编号与负责人一致，主管还须有 `plan_team`。页面按组织和岗位过滤人选。来源用于定位和防止错单，不替代网关身份和每次工具授权。

| 员工命令 | 必需输入 | 最小返回 |
| --- | --- | --- |
| `entryWait` | 客户端、公司、根单编号、带版本的来源，会议同时核对议题 | 该单编号、负责人、等待版本、修订号、问题、期限和静默状态 |
| `entryEvidence` | 相同范围，另带等待版本、修订号、事件编号、证据和明确批准 | 已收、单号、模式、等待版本、下一修订号、是否重复 |

来源版本描述用户提交时确认的范围，等待版本描述原单的某次订阅，事件编号用于区分补证。按[入口查询](../../backend/src/modules/employees/application/entry.ts)保留最近八单和条件刷新，列表不增加问题、补证正文或等待票据。查询单项时先用既有索引排除无关工作，命中后读取有界空间快照核对有效绑定。SDK 的条件读取缓存到等待期限后重新计算。沿用员工库的主外键、来源索引、事务和正文存储，无新表、文件副本、长期轮询服务或额外模型提供方。

## 关键流程与设计取舍

1. 首次自主派工先核对负责人、目标、材料、工具范围和费用。单人可独立完成，选择同事只给出协作范围。页面不指定工具调用次序。模型、插件、Skills 和 MCP 仍通过原有适配器与工具目录，[调度器](../../backend/src/modules/employees/application/scheduler.ts)按本轮权限和预算执行。
2. 负责人等待证据时释放执行位。其他工单可使用本人会话，不继承等待凭据。同人串行决策，不同员工可并行。只有等待中的有效根单能显示问题。问题按低信任文本展示，最多 240 个 UTF-16 码元。
3. 用户单独确认本次证据，最多 1,200 个 UTF-16 码元。页面在输入变更后清除确认，补证读写各限 10 秒，离开时取消请求。服务器重新检查来源、员工会话、授权、期限和等待版本，接受后先提交原单再唤醒。静默只收件，已有证据的等待项不能被覆盖。
4. 新观察由原员工结合本单证据与剩余额度重新判断。来源、员工后台和 SDK 沿用平台状态，不因收件而推断交付。停止只作用于目标工作树，撤权按实际受影响范围处理。调用次数、用量和未知费用保留在原账本。

## 麦克风输入与打断

麦克风提供额外的输入途径，原授权边界不变。私聊只走聊天。会议只有已授权的按人模式可以直接请求发言，其他模式下只记录意见，自主工作仍由用户另行提交。未授权模型、待回、引用或已有输入等情形按原入口约束降级。见[语音验收](../../docs/acceptance/office-intercom.md)。

## 异常与验证

过期、跨议题、来源版本错误或授权失效时拒绝新材料。丢失回执先核对原单，符合 M84 保留范围的原参数重放只返回既有收件结果，不触发第二次决策。不自动重发未知外部动作。降级前核账、停服并保留配套备份。旧程序的[恢复校验](../../backend/src/modules/employees/application/recovery-policy.ts)可能不识别新来源，须使用与旧程序匹配的升级前备份，并单独处理此后新增的记录。

- A140 用[入口选择](../../tests/entry-mode.test.mjs)及[目标与主管](../../tests/entry-goals.test.mjs)检查默认方式、独立授权、资格变化及兼容入口。
- A141 用[客户端](../../tests/entry-feedback-ui.test.mjs)、[服务端](../../tests/entry-feedback.test.mjs)和[请求协议](../../tests/entry-runtime.test.mjs)检查明确确认、状态失效、来源隔离和重放。见[前端设计](../../docs/architecture/entry-feedback-ui.md)和[服务端设计](../../docs/architecture/entry-feedback.md)。
- A142 用[跨入口工作循环](../../tests/loop-parity.test.mjs)和[SDK 联调](../../tests/sdk-integration.test.mjs)核对同一会话、用量、停止和撤权。[受控证据](../../docs/architecture/loop-parity.md)沿用 M87 合成场景，不能证明真实模型自主性、生产负载或实际扣费。

## 办公室入口一致性

通用项目以用户目标和授权成员为起点，文章模板由用户明确选择。群聊默认留言，发起自主工作时单独确认材料与权限。私聊、群聊、项目和会议复用工作单接口。新版模型工单按[结构化交付约定](../071-m71/plan.md)确认目标结果，接入[内置工具授权](../069-m69/plan.md)，交稿、求助与验收通过[统一状态](../076-m76/plan.md)同步。聊天只允许在本人私聊范围内按次引用获准的交稿。见[实测与回退](../../docs/acceptance/office-fixes.md)。

## 聊天保留

[聊天缓存](../../frontend/modules/employees/application/chatHistory.ts)以公司和员工分区，默认仅标签页，明确选择后保留到同源本机存储。单项不超过 20 万字符，只存本人最近 12 组成功普通问答与配置摘要。排除草稿和引用交稿的对话。[会话控制](../../frontend/modules/employees/hooks/useStaffChat.ts)在发送前与收到回复后检查本机副本，其他页面更改时提示核对。单次请求最多带入 6 组。[用例](../../tests/office-chat.test.mjs) · [复验](../../docs/acceptance/office-follow-up.md)
