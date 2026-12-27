# M110 公司助手逐项核对

在「对话」描述需求即可，见[使用举例](../guides/company-assistant.md)。下面的编号与动作名供维护和复验。对照基线为 M105–M110 首次交付时的[工作台](../../frontend/app/workbench/registry.ts)和[入口归属](../../frontend/app/workbench/destinations.ts)。

[逐条对话验收](../acceptance/M110-dialogs.md)列出 327 个动作的中文需求、确认次数、页面回执和执行断言。目录选择采用独立模型决定的受控回放，查询与写入通过原业务代码执行。

[线上实测进度](../acceptance/M110-online.md)单独记录真实模型调用。公司助手在首轮读取执行器生成的简明目录，再按需查找参数。后续观察区分查询成功、待提交与失败。模型根据当前目标和观察选择下一步，系统决定是否需要确认。没有独立凭据时隐藏服务端知识管理函数，不影响本机图书馆。授权仍在执行端复查。

此前 27 项主要放在高级管理，14 项以服务承接，14 项从助手进入，3 项在工作入口，1 项在连接入口。原分类只说明从哪里打开。逐项检查原操作后，58 项需要补充对话动作，包括已能处理一部分业务的模块。应用交付沿用三个专用工具。合计 58 项，327 个按模块区分的操作。M48 页面决策已退役，决策简报类请求改派自主工单，不含表中最后一列的专用工具，不重复计算一个操作的参数选项。

## 从目标到回执

1. [管理契约](../../shared/contracts/company-assistant.ts)只交给本公司的管理会话。助手通过 `business_catalog` 查目录，带模块编号取得每个动作的说明和必选、可选字段。数字是字符串，调研交付使用原路由 -1。员工、主管和插件的工具集保持原权限。
2. [分派器](../../frontend/modules/employees/application/business/index.ts)按编号和自有动作查表，`business_execute` 的 input 为 JSON 对象字符串。只收声明的文本字段，单字段上限 4096 字，外层 input 上限 12000 字。复杂材料按原领域规则验证或使用附件。禁止用工具名拼接路径、方法、身份或批准标志。
3. [公司助手](../../frontend/modules/employees/application/companyAssistant.ts)根据最新观察继续选工具。查询、普通新稿和可撤销的低风险调整直接办理。涉及原件、权限、跨公司、持久记忆、后台服务、费用、外发和删除的操作会显示核准内容。每轮最多 24 次决策。若还需另一项服务，模型可选择 finish.next=continue。收到本次操作回执后沿原需求读取新状态再决定，最多续办五次，每次仍受预算与单次核准约束。重复提交、授权过期或执行状态不明时停止，已经受理的操作保留。派工后由接单员工继续执行。
4. 公司变更按版本校验后只提交托管字段和事件。账本、员工会话和运行中工作由原服务维护。M76 每页取 20 条状态摘要，M68–M72 在核对指定单、偏好、授权或分支时读取当前公司后台快照，过期或跨范围请求被拒绝。只把对应动作的观察交给模型。文件、记忆原文和执行详情等面向本人的回执不拼入后续对话。对话关闭时取消在途准备，释放临时资源。关页无法撤销已发送的请求。

### 模型怎样修正一次选错的操作

首次决策及查阅名册后可见完整目录摘要。重新查询目录及指定模块时，返回该模块已登记的用途和动作说明，供模型区分同名操作。其他专用工具返回后附带关联模块的摘要。业务操作的观察还可带上与当前记录直接相关的模块说明，例如协作单与对应的云端任务。关联仅来自模块声明，限于公开目录中的一层，不代填编号，不改变权限。执行参数不合规时会返回该操作已公开的字段说明。不存在的动作未进入执行器，其错误在同模块合法操作成功后解除。已有动作的校验失败仍须原操作成功才能解除。超过重试上限、重复写入或仍有错误时放弃草稿。模型决定是继续还是结束，只有满足续办条件时才能请求继续。测试不向模型提供验收编号或正确答案。

协作单进行中会更新步骤。公司助手核对活动单的成员、状态和授权，保留对其他工作单的冲突检查。单内计数和日常进度不再使停止请求失效，终态仍会令旧请求失效。代码沙箱只在当前对话保存最近一份员工程序，原稿不会放入工具观察或模型历史。另见[虚拟文件程序设计](../../specs/039-m39/plan.md)。

## 核对表

第二列是原入口，第三列是本次核对的业务范围。第四列每项均有字段声明和处理函数。原入口不会因工具可用而自动展开。

| 模块 | 原入口 | 本次补齐或复用的业务 | 目录动作 | 直接调用的专用工具 |
| --- | --- | --- | --- | --- |
| 独立入口 调研交付 | 高级 | 按来源摘录、生成待审任务与文稿 | produce | — |
| M12 自主经营 | 服务 | 晨报、员工日报、摘录计划和立即执行 | daily、export、run、digest | schedule_manage |
| M13 团队协作 | 助手 | 主管人选、按部门流程提交团队单、停止和恢复、项目会议室新建改名、拉人、绑定项目、发言和删除 | roster、collaborate、control、rooms、room | team_plan、work_assign、organization_list、work_list |
| M14 技能市场 | 助手 | 技能及 MCP 连接、授权、回退、调用、归档与回执 | list、parameters、receipts、builtin、import、catalog、probe、connect、rollback、uninstall、grant、export、archive、run | capability_list、capability_install、capability_set |
| M15 企业知识库 | 助手 | 本地来源、历史版本、读者、选段、问答与撤回 | list、sources、collect、add、revise、grant、retire、search、excerpts、answer | knowledge_list、knowledge_manage |
| M16 智能会议 | 助手 | 议题意见、员工计费发言、决议派工、纪要和移除 | comment、speak、assign、minutes、remove | meeting_manage、work_assign |
| M17 人才管理 | 助手 | 试岗、评分录用、成长、培训与晋升、改名与常驻楼层 | interview、onboard、career、train、promote、profile | organization_list、department_create、employee_create、employee_update、employee_status、hiring_policy |
| M18 专业办公 | 高级 | 编辑办公稿及表格、批注、修订、恢复、转交和打印 | preview、rotate、print、duplicate、assign、list、read、history、import、copy、save、replace、restore、comment、resolve、meeting、knowledge、export | office_deliver、office_catalog |
| M19 经营分析 | 助手 | 按周期统计、按凭证关联收支、导出报告、登记实际账单 | summary、link、export、bill | finance_entry、budget_manage、business_report |
| M20 员工生活 | 高级 | 生活日历、生日与喜好、同事互动、外观 | calendar、preferences、interact、look | — |
| M21 公司扩张 | 高级 | 楼层、装修、设施、来访及房间服务、家具添置与移走 | list、add、rename、decorate、fit、remove、visit、leave、train、search、tools、furniture | — |
| M22 云端同步 | 高级 | 登录和设备、备份、合并、交接、巡检和撤回 | handoffs、share、unshare、handoff、evidence、approve、status、station、register、login、logout、devices、disconnect、list、history、export、push、pull、merge、inspect、queue、cancel | — |
| M23 公司间协作 | 高级 | 需求、报价、合同、资料授权、验收及转交 | list、post、quote、sign、close、grant、revoke、extract、deliver、deliverExtract、review、transfer、download | — |
| M24 员工与技能 | 高级 | 按目录录用员工、安装技能 | list、hire、install | — |
| M25 行业模板 | 高级 | 查看模板、建公司、切换公司和公司改名 | list、switch、rename、create | — |
| M26 工作复盘 | 高级 | 任务回放、复盘、转交与下载 | list、replay、detail、record、transfer、export | work_list、work_follow |
| M27 部门流程 | 高级 | 部门流程版本、停用、绑定和自查 | list、inspect、save、disable、attach、check | work_list |
| M30 模型验收 | 高级 | 查看脱敏调用和额度、导出、按样例计费验收 | inspect、export、test | — |
| M33 模型中心 | 连接 | 路由估价、连接、默认模型、报价与移除 | routes、connections、update、connect | employee_update |
| M34 长期记忆 | 高级 | 候选、记忆版本、有效期、检索和遗忘 | search、ledger、read、candidates、accept、ignore、save、retire、extract | work_assign |
| M35 自主调度 | 助手 | 待办排序、巡检和摘录调度 | priorities、watch、schedule | schedule_manage、work_assign |
| M36 网页调研 | 高级 | 逐站访问、跟随链接、摘引及清除历史 | sites、read、history、links、follow、collect、clear | — |
| M37 应用交付 | 助手 | 已有应用目录、确认投递与核对回执 | 沿用专用工具 | office_catalog、office_deliver、office_receipts |
| M38 混合检索 | 服务 | 融合检索、按来源选段、向量服务预检与调用 | search、extract、embed | — |
| M39 代码沙箱 | 服务 | 虚拟文件、受限语言、生成代码与本地运行 | syntax、draft、run | work_assign、office_catalog |
| M40 云端任务 | 高级 | 云端任务、文档、停止、删除和下载 | list、create、document、stop、delete、download | — |
| M41 多人协作 | 高级 | 共享任务、邀请、分工、评论、交稿、验收与转文稿 | list、inspect、create、join、decline、invite、cancelInvite、revoke、assign、comment、submit、approve、return、delete、extract、submitJob、document、download | — |
| M42 消息中心 | 工作 | 查询消息、切换已读、通知和同步 | list、mark、notify、sync | — |
| M43 自主规划 | 服务 | 本地原文规划、调整分工、补料与续办 | candidates、run、status | work_assign |
| M44 代码运行 | 服务 | 隔离环境、允许的依赖、代码运行和输出归档 | environment、run | — |
| M45 浏览器助手 | 助手 | 公开页面、导航、查询表单、分页与表格摘录 | sites、open、history、links、forms、next、follow、submit、extract | office_catalog、work_assign |
| M46 技能进化 | 高级 | 按反馈比较、发布、切换及移除规则版本 | versions、evidence、compare、publish、switch、forget | — |
| M47 执行观测 | 服务 | 执行统计、脱敏报告与本机清理 | report、export、clear | — |
| M49 动态浏览器 | 助手 | 动态页面、控件、专用窗口接收和关闭 | status、open、controls、step、export、sites、window、receive、save、close | office_catalog、work_assign |
| M50 持久工作区 | 服务 | 工作区文件版本、汇总、程序、隔离运行和派单 | list、read、create、save、remove、erase、restore、summarize、download、assign、environment、program、run | — |
| M51 团队通信 | 服务 | 协作推荐、本地协商演练、接单、拒绝和补料 | status、suggest、run | team_plan、work_assign |
| M52 质量评估 | 高级 | 质量评审与按证据修复 | review | — |
| M53 上下文引擎 | 服务 | 按授权压缩、复用与清理上下文 | compact、clear | — |
| M54 企业记忆 | 服务 | 企业记忆索引、临时召回、摘引和撤销 | list、index、temporary、search、extract、retire | — |
| M55 插件中心 | 助手 | 插件市场、安装、启停、依赖、调用、导出和回退 | market、installed、install、rollback、status、clear、export、run | capability_set |
| M56 可视化工作流 | 高级 | 流程模板、条件与执行 | list、plan、template、run | — |
| M57 Agent 评测 | 高级 | 评分、比较策略和工作流评测 | grade、compare | — |
| M58 桌面操作 | 助手 | 按配置转换、交付、读取和打开桌面文件 | convert、launch、list、read | office_catalog、work_assign |
| M59 企业组织 | 高级 | 组织、部门、邀请、成员角色与审计 | roles、list、inspect、select、create、department、editDepartment、removeDepartment、invite、update、revoke、cancel、leave、join、decline、audit | — |
| M60 分布式调度 | 服务 | 节点登记、撤销、派单、取消与下载 | list、register、revoke、submit、cancel、local、download | — |
| M61 订阅与计费 | 高级 | 试算、账单、导出、发起结账、同步和取消 | estimate、summary、export、checkout、sync、cancel | — |
| M62 Mac 客户端 | 高级 | 客户端能力发现、提醒、检查更新和窗口请求 | status、notifications、test、service、update、hide | — |
| M63 项目排期 | 高级 | 项目排期、并行度估算、调整和复制 | list、estimate、create、select、update | project_manage |
| M64 并行执行 | 高级 | 检查依赖、授权并行执行 | inspect、run | — |
| M65 版本审批 | 高级 | 核对原稿、版本审批和退回 | inspect、decide | work_follow |
| M66 交付打包 | 高级 | 验证版本完整性和打包 | verify、pack | — |
| M67 项目回放 | 高级 | 项目回放和导出 | replay、export | — |
| M68 员工会话 | 服务 | 指定员工的会话、工作偏好、分层记忆与个人经验 | summary、preference、memory、experience | — |
| M69 工具授权 | 助手 | 逐人单次选用、排除持续选用项、撤销在途工具 | available、revoke | capability_list、capability_inspect、capability_set |
| M70 同事协作 | 服务 | 同事消息类型及各分支进度 | progress | team_plan、work_assign、work_list |
| M71 自主派工 | 助手 | 原单授权、轮次、用量、版本与下载 | inspect、export | work_assign、work_follow、work_list |
| M72 员工后台 | 工作 | 清理、唤醒、补证、停止和单次操作确认 | remove、wake、intervene | work_list、work_intervene、work_follow |
| M76 工作状态 | 工作 | 按人或待办翻页查询实际状态 | list | work_list、work_follow、work_intervene |

## 业务边界与复验

- [组织、协作与云服务](business-organization.md)按当前账号及目标公司复核。Mac 临时服务窗口只能请求固定动作，由本人在原生对话中单次允许。系统权限、登录挑战、付款和安装由本人完成。
- [知识、网页、技能和插件](business-resources.md)按来源、读者与版本校验。站点访问和运行条件仍由宿主配置。管理员凭据、密码与密钥使用独立字段。
- [文件、流程和项目](business-projects.md)按文稿和工作版本传递。桌面应用、浏览器、打印机与容器需要相应环境。
- [经营和会议](../../frontend/modules/employees/application/business/management.ts)、[模型与报价](../../frontend/modules/employees/application/business/connections.ts)、[会话和工作](../../frontend/modules/employees/application/business/workplace.ts)共用原授权和回执。主管选人使用 team_plan。工作派发使用 work_assign。extensionsMode=only 可只带本单指定扩展，不改长期授权。个人经验限同一会话，最终以服务端校验为准。
- [本地规划和协商](../../frontend/modules/employees/application/business/analysis.ts)保留原有演练用途，进度限当前对话。自主工作仍按真实员工和后台工作状态决定下一步。[代码执行](../../frontend/modules/employees/application/business/runtime.ts)区分虚拟文件和隔离容器，容器预览票据仅可在有效期内使用。
- [目录测试](../../tests/business-catalog.test.mjs)核对编号、名称、专用工具、字段拒绝以及本表动作。[对话测试](../../tests/business-conversation.test.mjs)通过构建页、受控模型与内存服务核对实际落点。其余用例和未验证范围见[复验记录](../acceptance/M101-M110.md)。变更动作后须同步本表。
