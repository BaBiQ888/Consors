# M110 界面精简与全业务验收

## 职责与边界

用户在「对话」描述目标，按需核对敏感授权，到「工作」处理异常，在「成果」查看交付和原单。工作状态、交稿和审批均读取公司已有的服务与存档。界面不决定招聘、任务分解、工具顺序、验收或外发。

## 入口与依赖

[办公室](../../frontend/app/OfficeShell.tsx)根据[本机偏好](../../frontend/app/hooks/useCompanySurface.ts)提供四个日常入口。空公司与已有公司均从[公司主页](../../frontend/app/views/CompanyHome.tsx)或「对话」打开同一个助手。依赖 M76、M101、M105、M106、M107、M108、M109，见[分阶段计划](../../docs/roadmap/M101-M110.md)。

## 数据与接口

总经理名牌直接打开聊天。悬停菜单与聊天窗口的「交代工作」、总经理桌面、员工页、公司首页和底部「对话」按当前公司打开同一个管理助手。[总经理小窗](../../frontend/app/views/ManagerPanel.tsx)使用独立的非模态区域。查看其他员工进度时保留派工内容，两个头顶小窗在宽屏并排，窄屏切换时自动收起另一个。查看原单时暂时隐藏小窗。没有可用模型或预算时，可在可写公司为员工准备手动交付单，要求单独传入，保留员工原有便签。资料、凭据与授权均不随要求转交。空公司可进入招聘。[工位与派工复验](../../docs/acceptance/office-manager.md)

[功能注册表](../../frontend/app/workbench/registry.ts)与[入口归属](../../frontend/app/workbench/destinations.ts)按编号逐项核对，重复、遗漏和过期归属会报错。下表记录原显示去向。业务能力单独按[逐项清单](../../docs/architecture/business-tools.md)和[执行目录](../../frontend/modules/employees/application/business/index.ts)复核。手动入口继续作为回退。

| 日常去向 | 原工作台编号 | 操作边界 |
| --- | --- | --- |
| 工作与通知 | 42、72、76 | 待办、进度、审批、异常和对应根单 |
| 首次连接 | 33 | 未配置时可直接从主页进入，服务凭据仍由用户管理 |
| 公司助手 | 13、14、15、16、17、19、35、37、45、49、55、58、69、71 | 按有效授权管理组织、工具、知识、会议、派工、交付与分析 |
| 后台服务 | 12、38、39、43、44、47、48、50、51、53、54、60、68、70 | 执行、会话、协作与记录沿用各自权限，无需用户选择执行器 |
| 高级管理 | 18、20–27、30、34、36、40、41、46、52、56、57、59、61–67、调研交付 | 专用编辑、维护、诊断和旧流程保留，手动入口默认收起 |

## 业务动作与落点

[字段契约](../../frontend/modules/employees/application/business/contracts.ts)将说明、参数和实现登记在一起。下列路径复用原领域规则和服务，不调用面板按钮。

- [经营与人才](../../frontend/modules/employees/application/business/management.ts)、[模型连接](../../frontend/modules/employees/application/business/connections.ts)、[会话、授权与工作](../../frontend/modules/employees/application/business/workplace.ts)使用公司、账本和后台回执。
- [规划与协商](../../frontend/modules/employees/application/business/analysis.ts)、[隔离执行](../../frontend/modules/employees/application/business/runtime.ts)保留本地演练与真实模型的区别。
- [组织](../../frontend/modules/employees/application/business/organization.ts)、[知识和插件](../../frontend/modules/employees/application/business/resources.ts)、[网页](../../frontend/modules/employees/application/business/browsing.ts)、[项目与文档](../../frontend/modules/employees/application/business/projects.ts)、[工作区和桌面](../../frontend/modules/employees/application/business/files.ts)按账号、来源、权限和有效期复核，保留本人登录与系统确认。M37 沿用原应用工具。

## 关键流程与设计取舍

A195 「工作」直达状态与[本地项目和任务](../../frontend/app/workbench/LocalWork.tsx)。本地目标项目按原组件分页，其他项目和任务每次增加八条。点开原单时保留必要的授权与核账。日常访问移除经营模块菜单，收起执行诊断和派工配置。离线只展示本地项目与文件，办公室的「手动操作」可展开。

[成果页](../../frontend/app/views/CompanyResults.tsx)按公司读取工作状态，每页最多二十条工作记录，筛选已交稿根单，保留服务端的验收状态。翻页按版本替换，当前页没有交稿仍可翻页。只展示标题、员工与步骤，点击后按根单编号加载详情，未验收的交稿不会自动写入文件中心。既有项目文件和历史交付稿仍可按原入口查阅。断网与过期时提示刷新，不凭旧记录推断成功。

## 异常与验证

A195 [逐项检查](../../tests/business-catalog.test.mjs)核对工作台、动作清单、参数和专用工具。A196 [从对话到后台](../../tests/business-conversation.test.mjs)验证核准、续办、原单和员工会话。分别验证[经营](../../tests/business-management.test.mjs)、[执行](../../tests/business-execution.test.mjs)、[项目](../../tests/business-projects.test.mjs)、[工作区](../../tests/business-files.test.mjs)、[组织](../../tests/business-organization.test.mjs)、[知识](../../tests/business-resources.test.mjs)和[浏览](../../tests/business-browsing.test.mjs)。

A196 [公司助手联调](../../tests/company-assistant.test.mjs)覆盖空公司描述、招聘、配置、接单和撤权。[已有公司联调](../../tests/company-operations.test.mjs)覆盖增员、项目工单、返工、复核和周期管理。[界面专项](../../tests/company-surface.test.mjs)覆盖空公司、已有公司、异常提示、成果筛选、键盘关闭、目录归属和手动回退。按[验收记录](../../docs/acceptance/M101-M110.md)逐文件复验。

点右上角「…」可打开原经营工作台或切换到完整界面。切换只把一个视图标记存入本机浏览器，不改公司、工作单、预算、能力或授权。存储受限时仍允许本页切换。选择「切换到精简界面」清除偏好。未配置模型或服务不可用时保留连接说明，助手不会模拟执行。

## 公司助手对话回执

A196 按模块号和动作名对照当前目录、中文需求、独立模型选择与字段。每次从实际对话组件进入，核对是否需要确认、最新回复和业务落点。已覆盖 329 个操作。外部宿主和模型传输按组隔离，测试回放不进入产品。见[覆盖检查](../../tests/goals-coverage.test.mjs)和[逐项验收与限制](../../docs/acceptance/M110-dialogs.md)。

## 线上实测

[独立入口](../../tests/company-online.test.mjs)只使用本机已授权的线上连接与合成业务数据。按域选取自然语言需求，在编译页面发起对话，由模型自主选工具、取参、执行并生成结果。核验侧只在需要时确认目标变更，并检查工具观察、页面回复和写入记录。无可用额度立即停组。测试报告与模型配置不入库。

[进度表](../../docs/acceptance/M110-online.md)分开统计页面、组件、失败、额度阻断和待测项。恢复后重办相关前置需求，不重放既有调用。执行类验收只在当前浏览器内存中对照原稿、计划编号、主管候选池和简报资格。进度表按操作去重，同时检查汇总与逐行状态是否一致。[覆盖检查](../../tests/online-guards.test.mjs)只检查范围和契约，不证明线上通过。

## 免费层续测与证据

每次只运行公司助手线上验收文件的明确范围。使用合成数据、单一 HTTPS 连接、独立服务和临时数据库。可按连接别名、起止动作与调用间隔控制范围，找不到别名就停止。整条需求的输入不含预期动作。服务明确拒绝生成且没有重试指示的临时不可用响应，仅在 Gemini 验收中等待后重试一次。网络结果不明、授权或额度拒绝不自动重发。仅汇总各项进度，不发布原始请求、模型连接或账号信息。

详见[复验命令和逐项状态](../../docs/acceptance/M110-online.md)。撤回测试入口及相应断言即可恢复旧验收范围，不影响用户数据。

确认同一免费项目下另一个模型可用后，验收进程可通过 `CONSORS_LIVE_GEMINI_MODEL` 在内存中切换。仅限明确选中的单一官方 Gemini 连接，沿用密钥、地址和协议，不继承另一模型的参考价，不写回本机配置。这个选项只选择模型，不能判定免费资格。停用时取消该变量。页面检查分别比对同一会话的原文规划编号、授权范围、协商人选、文件存档和引文。脱敏报告逐次保存重试和失败。

带前置交付的工作状态检查，可显式启用 `CONSORS_LIVE_DELIVERY=1`。先让管理助手派一张本轮真实工作单，检查确认、接单与员工交稿，再取原单对照业务结果。求助、没有交稿、授权失败、超时和服务中断均停止该组。派单的前置记录不占用 329 项清单。交稿编号和内容只在测试进程内核对。插件案例仅编辑本轮实际导出的清单，不预置安装或回退结果。

同步验收每个窗口使用独立的临时客户端、页面会话和本机存档。两个窗口串行使用同一隔离同步站，共享模型连接、请求计数和限流。备用机登录、拉取、切换公司、修改知识、再次上传以及协作邀请都通过中文对话实际办理。仅在授权栏输入隔离账号凭据，导入公司后按同一总上限授权模型。准备步骤单独记录，既不把业务编号传给模型，也不把前置回执算作新增通过。复验时先核对原始版本、确认目标与交付内容，遇到缺失的前置回执立即停下。

隔离验收可选开启一次人工补述。适用于隔离的公司间协作、多人协作、企业组织、节点调度、工作流、项目排期和并行执行，以及作为前置的同步站注册、排期创建。只有页面明确放弃了草稿、校验中断或验收拒绝确认，且未确认、无交付和传输异常时，才等待新的中文需求。补述不含操作编号和工具参数，线上模型仍自行决定，原尝试与补述都落盘。已确认、状态不明或额度异常时立即停止。见[逐项验收](../../docs/acceptance/M110-online.md)。
