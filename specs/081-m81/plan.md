# M81 全业务入口自主化

[用户操作和回退](../../docs/M81.md) · [模块验收](../../docs/acceptance/M81-M81.md)

## 职责与边界

原入口负责限定候选员工、可选资料、来源版本与写回条件。模型依据最新观察选择动作，平台决定该动作是否获准。沿用 M80 的决策位、M72 的用量登记、M76 的状态与 M78 的验收。每名员工只有一个长期会话，等待时让出决策位，不同员工可并行。保留原按钮、离线演练与 M76 转派草稿。周期模式仅定时发起有界工作，时间表不指定员工的操作顺序。

## 入口与依赖

- [页面能力](../../shared/contracts/session.ts)与[传输适配](../../frontend/infrastructure/transport/http.ts)确认本机服务支持 `entryWork:1`。[工作台](../../frontend/app/workbench/WorkEntryProvider.tsx)提供存档写权限和后台定位。[工作卡](../../frontend/modules/employees/views/EntryWork.tsx)在展开时才挂载[本单授权](../../frontend/modules/employees/views/EntryConsent.tsx)和[查询客户端](../../frontend/modules/employees/hooks/entryClient.ts)。详见[授权设计](../../docs/architecture/entry-consent.md)。
- [私聊](../../frontend/modules/employees/views/Delivery.tsx)与[项目返工](../../frontend/modules/projects/views/RevisionForm.tsx)复用[归档](../../frontend/modules/employees/views/EntryArchive.tsx)或[版本写入](../../frontend/modules/projects/application/entryRevision.ts)。[群聊](../../frontend/modules/collaboration/views/Meeting.tsx)和[智能会议](../../frontend/modules/collaboration/views/MeetingsPanel.tsx)经[引用操作](../../frontend/modules/collaboration/application/entryNotes.ts)追加人工留言。见[稿件设计](../../docs/architecture/entry-private.md)与[讨论设计](../../docs/architecture/entry-chat.md)。
- [团队](../../frontend/modules/collaboration/views/TeamworkPanel.tsx)明确参与人。[计划](../../frontend/modules/employees/views/AutonomousSchedules.tsx)使用[值班命令](../../shared/domain/employees/operations.ts)。[服务装配](../../backend/src/bootstrap/wiring.ts)将[计划调度](../../backend/src/modules/workforce/application/schedule.ts)连接到同一员工服务。见[面板设计](../../docs/architecture/entry-team.md)和[授权生命周期](../../docs/architecture/entry-schedule.md)。

## 数据与接口

[来源](../../shared/contracts/work-status.ts)由类型、编号、可选议题号和版本摘要组成。来源仅供定位和核对，不能代替材料授权。[兼容与 v1 协议](../../backend/src/modules/runtime/commands.ts)均由[同一命令处理器](../../backend/src/modules/employees/application/commands.ts)执行。网页不能通过 `submit` 将即时派工登记为计划执行。

| 操作 | 输入与回执 |
| --- | --- |
| 提交或停止 | 带版本的 `origin` 绑定根单。返回 `accepted` 和 `id`。提交复用原单指纹，停止复核来源及版本 |
| `entry` | 同一空间传来源类型、编号、可选议题和根单编号，不传源版本。按接单顺序逆序返回至多八项，包含整组进度、待办、用量、下一步与有界结果。指定编号至多一项 |
| 条件刷新 | `ifRevision` 命中只返版本和未变化标记。进行中每 3 秒刷新，每轮最多 60 次，单次 10 秒超时，响应限 2 MiB。关闭时取消计时及查询 |
| 验收与采用 | `acceptDelivery` 使用完整交稿的 `deliveryVersion`。采用时重读指定根单，对照已验收状态、来源、员工、目标和正文，再在本地事务中核对业务版本与写权限 |
| 周期 | `schedule` 按空间与计划编号持久化授权。每次先登记稳定根单号与剩余次数，再内部提交。计划状态使用已有增量账本，初次同步与增量失效仍可返回完整账本 |

[查询服务](../../backend/src/modules/employees/application/entry.ts)先读工作修订。M85 起复用[来源索引](../../docs/architecture/entry-index.md)按空间、来源、议题和可选根单编号读取卡片。空结果或版本命中跳过正文。仅无独立索引的兼容接口在候选命中时读取该公司有界工作快照。空间限 32 棵树，每树最多 24 项。结果超过 30,000 字不返回正文与凭证。无分项正文、工具参数、授权或整板快照下发。见[字段与查询成本](../../docs/architecture/entry-query.md)。

SQLite 与 PostgreSQL 复用 `schedules` 主键、到期索引和 `watch_checks` 私有检查点。按 `(next,rowid)` 每页最多 128 条，未排期的过期快照另行分批清理。周期计划沿用员工与工作状态投影。单标签页只记至多 32 个未知接单编号和对应来源，不存稿件或授权。

目标项目的查询响应带同编号的 `projectBudget`。前端收到匹配编号后才允许新派工。仅显式交接检查 `projectCheck` 读取该公司有界工作快照，覆盖八条列表之外的根单和续单。只返回待处理编号、负责人、类别和核对版本。常规查询仍走来源索引。即时授权可选本人记忆和经验，见[授权范围](../../docs/architecture/entry-consent.md)与[复验](../../docs/acceptance/goal-projects.md)。

## 关键流程与设计取舍

1. 核对目标、授权成员、偏好、模型路由、资料和工具。插件与 MCP 走原工具目录，外部副作用逐次审批。协作人选由用户限定，员工决定是否请人协作。目标、资料或版本改变后重新授权。
2. [模型适配](../../backend/src/modules/employees/adapters/models.ts)按根单定位项目、会议或计划。分项共享原目标额度。[账本](../../backend/src/modules/workforce/application/duty.ts)在发送前复核预算，用根单、员工和调用编号去重。工具观察返回后重新决策，求助、无进展或耗尽轮次时退出。
3. [周期授权](../../backend/src/modules/workforce/application/recurring.ts)限单人、内置工具、七天内至多七次。试跑占次数。每次重查前单、授权与配置。两个存储域之间没有分布式事务，若已扣次数而接单结果不明，保留编号供核对，禁止盲目补发。
4. 交稿、验收和写回分开。追加记录以根单去重，不改旧稿及人工决定。无版本旧单可在员工后台处理。续办和退回产生独立工作单，重新核对授权。

## 异常与验证

等待回执时关闭页面不会自动重试。失效的授权阻止调用，未结清的分项阻止验收。暂停和撤销阻止后续周期调用，已发送的请求仍须核账。切换传输协议保留记录，程序降级前应处理在途工作并恢复匹配的备份。

- A119 由[本单授权](../../tests/entry-consent.test.mjs)、[六类证据](../../tests/entry-query.test.mjs)和[旧转派](../../tests/work-transfer.test.mjs)核对行动变化与隔离。
- A120 由[网页回执](../../tests/entry-client.test.mjs)、[私聊返工](../../tests/entry-private.test.mjs)、[讨论](../../tests/entry-chat.test.mjs)、[团队](../../tests/entry-team.test.mjs)与[回环 HTTP](../../tests/entry-runtime.test.mjs)核对版本、费用和采用。
- A121 由[调度](../../tests/entry-schedule.test.mjs)、[旧周期](../../tests/m12.test.mjs)、[巡检](../../tests/m35.test.mjs)及[数据库](../../tests/postgres.test.mjs)检查重放、恢复和清理。真实供应商、连续跨日与原生数据库故障待复验。

## 员工操作与成果归档

[头顶菜单](../../frontend/app/views/HeadActions.tsx)保留一个交代工作入口。[员工便签](../../frontend/app/views/OfficeNote.tsx)按动作显示第一步。协作先选在岗同事，也可改为独立完成。交资料先选文件，选择后保留员工草稿，原派工核对仍需明确授权材料。兼容的个人交付表单从「更多交付方式」打开。选择动作、取消选人、收起资料都不会创建工作单。

[工作台搜索](../../frontend/app/workbench/ModuleMenu.tsx)匹配常用词和模块名称。聊天回到员工名单，文件打开文件中心，任务优先匹配工作状态。有本机服务时可直达预算用量。离开编辑中的模块沿用工作台的未保存提醒。搜索不读取聊天和文件内容。

[派工核对](../../frontend/modules/employees/views/EntryConsent.tsx)保留参与人、模型、资料范围和费用影响，服务地址可展开核对。[工作卡片](../../frontend/modules/employees/views/EntryWork.tsx)收起单号和 Token 数，待核账提醒保持可见。验收与另存分开，另存前再次核对公司、来源版本、员工和已验收正文。目标项目还需复核项目负责人，并把已存稿件的工作单编号登记在该项目中。

[归档](../../frontend/modules/employees/views/EntryArchive.tsx)用[正文标题](../../frontend/modules/employees/application/deliveryTitle.ts)或员工名与交稿时间命名，允许保存前改名。任务标题、日志和下载文件名不再截取原指令。保存后按员工、工作单编号和正文核对归档件，可直接打开[只读预览](../../frontend/modules/employees/views/DeliveryReader.tsx)或下载。旧文件不改名，不会为命名调用模型。回退界面后，已归档文件可在文件中心继续查看。

复验关注[头顶动作](../../tests/head-actions.test.mjs)、[工作台搜索](../../tests/office-interaction.test.mjs)与[原入口派工和归档](../../tests/entry-private.test.mjs)。

## 从工作卡片处理待办

[操作面板](../../frontend/modules/employees/views/EntryActions.tsx)只在来源和人员仍匹配时挂载。显式请求 `entryPending` 时服务读取有界工作快照，仅对本单工作树复用工具预览，返回待办标识和单次操作。确认与核账沿用原有运行时，另核对来源、根单与调用编号，只回短回执。普通列表不含参数。

即时补料与返工经[授权面板](../../frontend/modules/employees/views/EntryConsent.tsx)以独立编号提交，同来源同版本的新单仍由来源索引读取。员工后台无来源的后续单维持原规则。见[操作测试](../../tests/entry-feedback-ui.test.mjs)、[来源检查](../../tests/entry-query.test.mjs)、[重启用例](../../tests/delivery-outcome.test.mjs)与[回退](../../docs/acceptance/office-follow-up.md)。

## 本机复验

周期计划已入库且模型回执未到时，切换后仍能根据原入口定位工单，不重复登记计划。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 组单预检与接单回执只保留一份

员工后台、原入口授权页和公司助手各自校验工单的目标、资料和工具数量，非法字符只在原入口授权页检查，上限数字和提示语也各写一份；原入口与公司助手还各写了一遍接单回执核对。现目标 1,200 字、资料 12,000 字、工具 16 项和非法字符规则由[工单契约](../../shared/contracts/work-order.ts)的 `orderLimits`、`unsafeText`、`orderInputIssue` 提供，后端准入也读取同一组常量。三处页面提示一致，员工后台和公司助手也会在发出前拦下含控制字符或方向覆盖字符的文本，不必等服务端拒绝。接单回执由 [harnessClient](../../frontend/modules/employees/hooks/harnessClient.ts) 的 `acceptedOrder` 核对：续办和返工沿用员工后台的 `receiptFor`，新单核对接单编号。员工后台提交新单时服务端返回看板而非回执，因此仍按原方式处理。复验：`work-order-contract`（新增）、`entry-consent`、`company-assistant`、`company-operations`、`entry-goals`、`entry-schedule`、`entry-feedback-ui`、`continuation-desk`、`delivery-review` 各自单独运行。
