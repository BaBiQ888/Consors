# M76 自主工作单状态查询

[统一工作状态](../../specs/076-m76/plan.md) · [M72 恢复](../../specs/072-m72/plan.md) · [值班摘要](work-status-duty.md) · [模块测试](../../tests/work-status-harness.test.mjs)

## 状态归属

[任务树](../../backend/modules/employees/domain/turns.mjs)和[调度器](../../backend/modules/employees/application/scheduler.mjs)决定执行人、阶段、额度及回信。员工依据本单的最新观察选择行动。状态页仅查看投影，不创建会话、消费轮次、调用工具、审批或重发请求。单人工作与同事分项采用同一格式，按实际执行的员工筛选。原入口、调用记录和工作单详情的权限保持独立。

[仓库](../../backend/modules/employees/application/recovery.mjs)提供两个同步查询，调用前由服务核对客户端与公司。工作修订号沿用当前连接标识、空间和员工库中的工作版本。仅会话变化不使工作查询失效。提交工作单快照后，即使摘要不变也要刷新版本。重启后必须重新读取。[合并服务](../../backend/modules/employees/application/work-status.mjs)负责绑定值班版本、人员筛选和每页条数。

| 查询 | 返回范围 |
| --- | --- |
| `workStatusRevision(key)` | 只查空间版本，不取任务快照或会话列表。 |
| `workStatus(key, {owner?, limit, before?})` | 返回修订号与摘要列表。每页上限必填，取 1 至 51。上层可多要一条判断是否还有下一页。游标 `before` 使用 active、updated、id，排除上页最后一项。 |

同一查询先列出未结束及需关注的工作（`active=1`），再列出已交付、已停止和历史记录（`done`、`stopped`、`superseded`、`reported` 为 `active=0`）。组内按更新时间降序、ASCII 编号升序。当前需帮助的分项已回复负责人，因此仍需关注但不再占用等待数。待核账的分项尚未交付，保留在等待数中。一个员工可有多项工作，等待不阻止其接收其他任务。

每行仅含 id、root、owner、kind、status、updated、engine、attempts、limit、used、waiting 及可选的 origin。attempts 是本项的决策次数，used 是根单及全部分项的累计次数，limit 是整单上限，waiting 是直属未结束分项数。origin 仅含进入自主工作的来源类型和编号，仅允许模型根单按[共享契约](../../shared/contracts/work-status.mjs)提交。来源信息不能扩大员工权限。摘要不包含目标或成果正文、模型参数、授权、经验、会话、工具调用参数和历史。

[分工日志核对](../../backend/modules/employees/application/plan-journal.mjs)在同一遍校验中按分项名比较最新的指派事件。已改派项记为 `superseded`，早期版本中仍有效的分项保持原状态。根单已交付或停止时，其他已回报的子项求助记为 `reported`。两者均以 `history` 展示，不进入当前待处理组。仅改变摘要，保留原执行状态、回信和轮次。重启时沿用同一规则。

## M77 补料续办

求助根单在用户确认补料并重新授权前保持待处理。服务接受 `op=continue` 后，同一事务保存两份独立工作单和状态摘要。原单保留 `phase=help` 与 `continuedBy`，新单通过 `continuedFrom` 指向原单，按新授权独立计算轮次和状态。原单和其中仍求助的分项在摘要中记为 `reported`，已改派的分项仍优先保留 `superseded`。

[状态展示](../../backend/modules/employees/domain/work-status.mjs)通过 `id === root` 区分历史工作单与历史分项。历史工作单显示「已补料续办」，打开时仍进入原单，再由员工后台查看关联单。摘要不增加关联编号、求助内容或补充资料，也不推测新单是否交付。清除新单或重启时仍按原单保留的关联标记归档，避免重复提示补料。沿用原有排序键和分页索引，无需增加列或额外查询。

## 事务与资源

[SQLite 适配器](../../backend/modules/employees/adapters/sqlite.mjs)在同一独占连接创建[摘要表](../../backend/modules/employees/adapters/work-status.mjs)。主键为 `(space, id)`，space 外键指向 employee_spaces，删除空间时级联回收。排队工作可能还未创建员工会话，不能要求 owner 引用已有会话。分项通过 `(space, root)` 引用同表主键，事务提交时检查引用，允许分项先于根单入库。`employee_work_root` 索引支持删除时核对引用。整单用量和来源只写根行，避免每轮都更新同组其他人的记录。

每次启动复用已有恢复扫描，先恢复未决调用，再按有效快照回填和核对投影。旧档缺失根单自引用时取自身编号，缺更新时间时取创建时间或 0，缺轮次时按 0 展示，缺上限时用 0 表示未知。默认值不写回工作单。普通写入将版本、任务、会话与投影放在同一事务，写入失败一并回滚。清除工作单时移除对应摘要。

列表按空间走 `employee_work_recent`，按空间和员工走 `employee_work_owner`。两者统一以 `(closed, reverse_time, id)` 为末尾排序键。生成列分别取活跃标记的反值及负更新时间，游标可直接用三列升序比较。同毫秒工作按编号续查。复用四条预编译语句处理首屏与后续页，只查所需摘要及同空间根行，不反序列化任务快照。

正常入口每空间最多保留 32 张根单，每棵树最多 24 项。提交时按该空间的任务和旧摘要计算差异，只落盘新增、变化或删除的摘要。每次操作使用的临时集合随后释放，不常驻任务副本，不创建轮询器和额外文件。完整工作单仍按原机制保存，这项优化不能消除原快照序列化开销。

## 验收与回退

独立执行 `node --test --test-concurrency=1 tests/work-status-harness.test.mjs`。M76 在 macOS arm64 使用本地临时 SQLite 库串行验证，7 项通过，覆盖历史求助、查询隔离、稳定翻页、旧库恢复、失败回滚及待核账处理。

M77 在同一文件增加本地协商缺料、授权后同人翻页、清除新单和重启的验证。涉及页面时先单独构建，再执行 `make test FILE=tests/work-status-desk.test.mjs PATTERN='^M77 '`，核对历史工作单与分项的标签和查看入口。

在 24 项合成工作单上，`EXPLAIN QUERY PLAN` 显示四类查询使用对应排序索引、根单主键，未出现全表扫描或临时排序。计数触发器记录到重复保存写入 0 行摘要，单个分项增加一轮更新 2 行，分别为分项及根单。该样本只计算摘要表行数，未测索引页、写前日志字节数、进程峰值内存或长期吞吐。

升级前停服、核对未决调用并留存整库备份。回退时恢复匹配的旧程序与升级前备份，再核对升级后的授权和调用记录。摘要可由工作单重建，不能用来恢复审批或重发未决请求。
