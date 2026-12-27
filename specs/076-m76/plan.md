# M76 统一工作状态与自主决策运行时 · 技术设计

[需求](spec.md) · [任务](tasks.md) · [操作说明](../../docs/M76.md) · [验收](../../docs/acceptance/M76-M76.md)

## 职责与边界

M76 将本机值班和自主派工的进度汇总给用户，并将本次决策需要的事实提供给员工。两个视角各自按需取字段。员工看不到其他单的状态页。状态查询不会执行、签收、批准或撤回任何工作。旧授权继续依原范围有效，生成自主草稿不修改原记录，用户须另行授权。未登记的离线脚本和页面内计算不在服务端摘要内。

助手可按员工查询实际工作状态、待办和可选下一步。隔离实测先让员工真实交付，再将状态列表中的根单编号和负责人同原始工作单核对，不用空列表代替有结果的检查。

## 入口与依赖

| 层 | 接口与责任 |
| --- | --- |
| 视图 | [状态面板](../../frontend/modules/employees/views/WorkStatusPanel.tsx)按目标跳转，[状态列表](../../frontend/modules/employees/views/WorkStatus.tsx)与[会话摘要](../../frontend/modules/employees/views/SessionNotice.tsx)共用[分页读取](../../frontend/modules/employees/hooks/useWorkStatus.ts) |
| 旧工作接续 | [资料选择](../../frontend/modules/employees/views/WorkTransfer.tsx) → [草稿](../../frontend/modules/employees/hooks/workTransfer.ts) → [派工与历史](../../frontend/modules/employees/views/HarnessDesk.tsx)，经[办公室](../../frontend/app/OfficeShell.tsx)或[工作台](../../frontend/app/Operations.tsx)传递 |
| 共享契约 | [状态与来源](../../shared/contracts/work-status.ts)负责状态枚举与来源格式，[页面传递](../../shared/contracts/handoff.ts)区分读取指定根单和准备新单 |
| 服务 | [组装](../../backend/src/modules/employees/runtime.ts)注入两个读接口。[命令](../../backend/src/modules/employees/application/commands.ts)在完整看板前分流，[分页服务](../../backend/src/modules/employees/application/work-status.ts)负责版本、归并和游标，[状态语义](../../backend/src/modules/employees/domain/work-status.ts)负责短字段与排序 |
| 持久化 | [值班查询](../../backend/src/modules/workforce/application/work-status.ts)使用[索引](../../backend/src/modules/workforce/persistence/work-status.ts)，[工作单恢复](../../backend/src/modules/employees/application/recovery.ts)维护[可重建摘要](../../backend/src/modules/employees/adapters/work-status.ts) |
| 决策 | [调度](../../backend/src/modules/employees/application/scheduler.ts)核对当前工作，[循环状态](../../backend/src/modules/employees/application/loop-state.ts)计算余量并识别重复，[规划](../../backend/src/modules/employees/application/planner.ts)投影模型可见观察 |

## 数据与接口

在现有受保护的 `POST /api/harness` 使用 `op=workStatus`，必填 client 和 company。可选 owner、limit（默认 20，范围 1 至 50）、ifRevision 或 cursor，后两者互斥。版本 1 返回 revision、items、more、nextCursor。首屏版本相同仅回 version、revision、unchanged。未知参数拒绝。客户端按公司和员工重建读取，过期或异常回执不可覆盖新范围。

每行仅含 source、id、root、owner、kind、state、step、label、reason、next、updated，按需附 target、origin 和 progress。来源与编号合起来识别一项工作。列表不含正文、完整目标、审批参数、费用明细、会话或历史。只有打开原记录才看详情。旧发言缺少渠道时保留“群聊或会议发言”。原票据的完成不能替代项目验收。

根单可选 origin，仅允许六类来源和一个编号。它是提交方声明的线索，服务不据此查原文、推断归属或授权。[准入](../../backend/src/modules/employees/domain/orders.ts)限定为已确认的模型根单，纳入幂等指纹与[单次确认](../../backend/src/modules/employees/domain/turns.ts)。不含来源的旧请求保持原指纹。子项读取根单来源，决策副本剔除来源。

[M77 补料续办](../077-m77/plan.md)沿用 `history` 状态。原求助单已续办时，状态摘要仍指向原单，详情按双向编号查看独立授权的新单。关联编号只保留在详情。

## 关键流程与设计取舍

1. 两个读接口同步取版本，加入空间、员工与页大小生成修订号。无变化时跳过两边列表。查询期间版本不符即拒绝。单后端进程同步读取，不承诺跨数据库的分布式快照。
2. 两侧各取至多 limit + 1 项，按需处理在前、时间降序、ASCII 编号和来源升序归并。仅推进实际返回行所属流的位置，保留另一侧余量。签名游标绑定修订号，进程密钥不落盘。重启、筛选变化和新工作均需从首页恢复。
   [分工日志](../../backend/src/modules/employees/application/plan-journal.ts)按每项当前有效的指派判别历史版本。已被替换或所属根单已经完成、停止的旧求助仅作历史记录，保留真实回信与原始用量。
3. [旧工作接续](../../docs/architecture/work-transfer.md)默认仅传目标。明确选择一份资料后再经新单独立授权。转派不触发旧入口写回，保留现有会话与撤权机制。
4. [每轮决策](../../docs/architecture/work-loop.md)先检查最近持久化事件，再组装当前员工可用工具、扣本轮、模型选择、平台复核、保存观察与回执。等待同事、工具或确认时释放决策位置，回信按任务与版本唤醒。工作状态页不负责驱动循环。

## 自主执行与可替换性

员工依据本项观察，在当前工具目录内选择直接交付、求助、查证、复核或调整分工。模型收到 workState v1，含本项轮次、扣本轮后的全树余量、最近事件类型、适用时的当前分工和最近复核统计。余量是快照，其他员工也可能消耗，执行以平台核验为准。技能、插件、MCP、经验和同事协作沿用[工具目录与模型适配器](../../docs/architecture/decision-adapters.md)。不依赖供应商内部会话，不增加外部 SDK 或新框架。演练独立标注。

## 异常与验证

同错三次、已知内部错误交替四次、连续相同参数且相同结果的指定只读操作三次，在下一次计费前求助。不同参数、新证据或回信打断对应序列。工具和模型结果不明时留待核账，禁止自动重发。受控用例覆盖[决策变化](../../tests/work-loop.test.mjs)、[分项改派与重启](../../tests/negotiation-runtime.test.mjs)、[跨来源与隔离](../../tests/work-status.test.mjs)、[跨入口串行](../../tests/unified-sessions.test.mjs)、[值班](../../tests/work-status-duty.test.mjs)、[自主单](../../tests/work-status-harness.test.mjs)、[分页界面](../../tests/work-status-desk.test.mjs)、[根单定位](../../tests/harness.test.mjs)和[转派](../../tests/work-transfer.test.mjs)。未用真实供应商验证效果。

## 资源与存储

[值班回执](../../docs/architecture/work-status-duty.md)复用 runs，新增两条部分表达式索引，排除自主单计费与无执行人的停止标记。[自主摘要](../../docs/architecture/work-status-harness.md)以空间与编号为主键，空间外键级联，根单外键延迟检查。公司、员工、根单各有索引。同事务对比当前空间短行，仅更新差异。原工作单仍整体保存。启动回填可能增加耗时，索引增加磁盘与写入成本。没有额外附件副本、常驻读者表或定时后台扫描。

[前端读取](../../docs/architecture/work-status-desk.md)只留当前页，前台首屏有活动时最多追加 60 次，每次完成 5 秒后再取，10 秒超时，切换或卸载清理。翻页、出错和纯终态改用手动刷新。原详情看板仍可能全量读取，不能用摘要样本估算其峰值。

## 开源协作与维护

升级前停服备份数据和浏览器存档，一起更新前后端。旧版服务缺少读口时提示失败，不降级抓取整账。升级失败保留现场，退回 0.79.0 时恢复匹配的程序和原备份，人工核对升级后外部调用。复验命令、样本和限制见[验收记录](../../docs/acceptance/M76-M76.md)。无新增依赖、许可证或生产配置。

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/employee-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

## 工作待办和跨入口刷新

- 统一状态读取新增可选的 `attention: true`，只支持公司范围。存储层在分页前按已提交的工作状态筛选待验收根单、待帮助根单以及需要处理的分项。沿用现有空间、排序和根单索引、20 条默认页长和最多 50 条的限制，不读取值班账本或工作快照。普通请求的返回字段、权限和顺序保留。两个视图的游标签名与版本分离，验收或返工后旧游标失效。没有新增表和迁移。
- [办公室](../../frontend/app/OfficeShell.tsx)复用一份待办首屏，当前公司切换时卸载。可见时每 15 秒检查版本，单次超时 10 秒，每次激活至多自动轮询 60 次。打开概览或消息中心、派工状态变化及手动操作可立即重读。
- 工作概览和消息中心共用同步反馈。重新同步期间停用重试按钮，校验成功后提示 5 秒。失败时标明旧数据，避免误报空列表。筛选校验错误还可能涉及版本或页长，只提示核对版本及更新后的重启建议。
- [入口进度](../../frontend/modules/employees/views/EntryWork.tsx)和[员工后台](../../frontend/modules/employees/views/HarnessDesk.tsx)通过页面内公司范围的刷新事件通知其他视图。事件只触发重新读取，不携带工作稿件，不直接宣告完成。监听在卸载时清理，迟到请求由中止信号隔离。
- [工作状态](../../frontend/modules/employees/views/WorkStatus.tsx)隐藏已同步的聊天及模型回合成功回执，按需展开诊断编号。验收稿另存文件后才建立办公室归档记录。参考[实测复验](../../docs/acceptance/office-fixes.md)。
- 对 `duty` 的 `uncertain` 行，按执行编号和员工匹配当前公司已同步的同状态回执。有调用登记时，以 `actual` 是否存在区分核账状态，零元有效。未匹配和自主单沿用原提示。仅改变展示，保留服务端状态、分页与防重复执行提示，无新增请求。

## 状态枚举与文案只保留一份

值班回执的类别和状态、工作单阶段的显示文案统一放在[状态契约](../../shared/contracts/work-status.ts)。值班账本类型、统一状态校验、员工后台和原入口进度都从这里读取，新增取值时类型检查会提示缺漏。原先同一状态在不同页面写法不同：工作单 `thinking` 在员工后台显示「决策中」、在工作状态页显示「选择下一步」；值班 `cancelled` 在简报显示「已停止」、在工作状态页显示「已取消」。现统一为工作状态页的写法，排队、额度、待核对、失败和停止在两类工作中用同一词。只改显示文字，存档、接口字段和枚举值不变，回退时还原文案即可。复验：`work-status-duty`、`work-status-harness`、`work-status`、`work-status-desk`、`wake-desk`、`wake-status`、`ledger-history-ui`、`entry-feedback-ui`、`m47`、`m42`、`company-surface` 各自单独运行，以及 `interface` 中 `^M5 private model work waits for a budget`。

## 工位只读查询 · A101

[desk-screens.ts](../../backend/src/modules/employees/application/desk-screens.ts) 沿用员工服务的客户端和公司隔离键，从状态索引读取每位员工的首条在办状态。只对本人已交稿且所有分项与回执已收束的根单读取结果，保留验收状态，正文截到 1200 个 UTF-16 码元以内。只返回根单编号、执行人、工作标签、步骤、时间和可选节选，不发起工作或代替用户验收。

[useDeskScreens.ts](../../frontend/app/hooks/useDeskScreens.ts) 仅在巡视或查看电脑时为当前楼层发起一批查询。人员、隔离键或工作版本变化都使缓存失效。命中相同版本时跳过工作快照。可见页面正常每 10 秒核对，工作变化通知可提前刷新。请求 8 秒超时，出错清空后台数据并退到 30 秒重试，关闭后取消请求。无服务时仅使用本地存档。见[巡视验收](../../docs/acceptance/office-patrol.md)。

### 选中员工的交稿记录

默认巡视频率与单条节选保持不变。打开员工电脑时仅对选中员工展开最近 12 份已完成根单，按更新时间降序和根单编号稳定排序，单份最多 16000 个 UTF-16 码元。仍排除未收束分项、待核对回执和内部观察。其他员工仍为一份、1200 码元。切换员工或退出阅读即取消之前的请求，新的查询重新校验范围与版本。
