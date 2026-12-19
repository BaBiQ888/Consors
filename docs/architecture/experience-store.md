# M75 员工工作经验存储

## 谁可以写入和读取

员工根据本单最新状态决定是否通过[经验工具](experience-tools.md)提出工作方法、何时查阅获准使用的方法。模型的提议留在原任务中，用户核对并确认后才能成为个人经验。[命令层](../../backend/src/modules/employees/application/experience-commands.ts)在确认时核对授权、员工、交稿状态、真实来源任务及所属根单。提议、确认、选择和查阅是独立动作，确认本身不赋予新单读取权。查阅结果仍按低信任数据处理。

[存储适配器](../../backend/src/modules/employees/adapters/experience.ts) 只接受通过应用层校验的命令。客户端与公司共同派生 `space`，调用方传入员工编号 `owner` 和已建立的长期会话编号 `session`。每次读写按 `(space, owner)` 精确查询并核对会话编号。会话缺失或不匹配时拒绝操作，不创建会话、不推进轮次。不同员工沿用[统一会话](unified-sessions.md)的独立执行位置。

## 内部接口

[数据库入口](../../backend/src/modules/employees/adapters/sqlite.ts) 在初始化回调的 `database.experience` 暴露同步方法。下表省略前三个参数 `space, owner, session`。经验记录只返回 `{ id, owner, session, source, kind, text, created }`，时间单位为毫秒。只有来源编号可追溯到原任务，任务材料、工具凭据、模型历史和员工指令均无对应存储字段。

| 方法 | 行为与返回范围 |
| --- | --- |
| `remember({ source, root, kind, text })` | 每位员工每个已交稿任务一条。根单默认 `root = source`。子单传本身编号及实际根单编号。相同来源、根单、文字和类型重复确认返回原记录，改写、已遗忘或已清单时拒绝。每条新增经验生成独立 UUID。 |
| `list()` | 返回本人最多 12 条有效记录，按确认时间倒序，同毫秒按写入顺序倒序。适用于用户管理经验。达到上限后拒绝新增，由用户决定遗忘哪条。 |
| `get(id)` | 按本人和经验编号读取一条。未命中、已遗忘或属于他人时返回 `undefined`。运行中的查阅工具只需要精确读取已授权的那条。 |
| `forget(id)` | 应用层先停止仍使用这条经验的工作。命中时移除有效记录并返回 `true`，否则返回 `false`。 |
| `forgotten()` | 仅返回当前员工已遗忘且根单仍保留的来源编号，供界面刷新时隐藏重复提议。按编号排序，最多 768 个，不含正文。 |

`kind` 取 `manual` 或 `proposal`。[领域校验](../../backend/src/modules/employees/domain/experience.ts) 要求提交的原文已去首尾空白，单行、1 至 240 个 UTF-16 单元，拒绝控制字符、格式控制、损坏的代理项及替换字符。入库与向调用方返回时复核，避免无提示改写用户确认的文字。格式校验无法判定文字是否包含个案事实，用户仍需核对方法本身是否适合跨单。

## 事务、约束和资源

经验与工作单共用 SQLite 连接、预编译语句和同步保存点。确认时在同一事务核对会话和已清单记录，先判幂等再检查 12 条上限。外层事务失败时，确认、遗忘和清单一起回滚。适配器不维护内存副本，不开启额外线程、定时器或文件。经验单独按需读取，普通工单快照和员工摘要不会加载经验列表。

| 表或索引 | 约束与访问模式 |
| --- | --- |
| `employee_experience` | 严格表，主键 `(space, owner, source)` 阻止同一任务重复确认，支持按员工遍历已遗忘的来源。复合外键 `(space, owner)` 引用 `employee_sessions`，删除会话时级联删除。沿用会话表禁止替换身份的写入规则。 |
| `employee_experience_id` | 有效记录的 `(space, owner, id)` 部分唯一索引，支持精确查阅及遗忘。 |
| `employee_experience_recent` | 有效记录的 `(space, owner, created)` 部分索引，反向遍历利用隐含的 rowid 处理同毫秒写入，列表无需临时排序。计数只涉及本人有效记录。 |
| `employee_experience_forgotten` | 空标记的 `(space, root)` 部分索引。清除某根单时只回收该公司的对应标记。 |

保留工作单可以单独清除，所以来源编号不设到工单的级联外键。遗忘时清空 `id, kind, text, created`，仅留下员工、来源及根单编号，旧确认即使在重启后重放也会被拒绝。每个空间最多保留 [32 份工作单](../../backend/src/modules/employees/domain/orders.ts)，每单含根任务最多 [24 项任务](../../backend/src/modules/employees/application/messages.ts)，因此遗忘标记随在库任务数量变化，最多 768 个。调整队列限制时需同步审查 `forgotten()` 的读取上限。

清除根单时，`markRemoved` 写入既有的 `employee_removed`。同一条语句触发 `employee_experience_clean`，删除该根单及子单对应的空标记，仍有效的经验保持可读。此后由已清单记录阻止重放，再遗忘该根单下的经验时直接删除整行。此保证依赖平台从真实任务解析 `root`，不能接受客户端自行选择根单。遗忘只影响这份经验和后续读取，不能撤回已发送的模型输入，也不会自动抹去原任务、旧备份或 WAL 中的历史内容。

## 升级、回退和模块回归

启动时在现有独占事务内幂等创建表、索引和触发器。旧库初始经验为空，不扫描历史任务生成经验。初始化失败时关闭连接并回滚，保留原库排查。升级前停写并备份完整员工数据库。需要回退时停服、保留升级后的库，再恢复匹配旧版本的整库备份。恢复旧快照可能丢失新确认或撤销记录，重新启用跨单读取前须核对授权。

在仓库根目录单独执行以下命令。

```sh
node --test --test-concurrency=1 tests/experience-store.test.mjs
```

[模块用例](../../tests/experience-store.test.mjs) 使用内存库和临时文件，检查同源幂等、容量边界、员工和公司隔离、会话失效、嵌套回滚、清单前后遗忘、重启及外键完整性。通过 `EXPLAIN QUERY PLAN` 核对有效列表、精确读取和空标记清理索引，检查列表未使用临时排序树。该范围不覆盖模型服务、界面授权流程或长时间内存表现。
