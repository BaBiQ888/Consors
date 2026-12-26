# M79.5 员工数据的双库适配

[启动与恢复](../../backend/src/modules/employees/application/recovery.ts)接收数据库依赖。保留原有 `openEmployeeRepository(path)` 的 [SQLite 文件模式](../../backend/src/modules/employees/adapters/sqlite.ts)，注入 PostgreSQL 连接时由[独立适配器](../../backend/src/modules/employees/adapters/postgres.ts)创建表并恢复工作。连接失败时停止启动，防止用户在空库下重新派工。两者共用[行仓库](../../backend/src/modules/employees/adapters/employee-rows.ts)与恢复校验。界面、授权、工具目录及员工的自主决策保持原有契约。

## 数据与查询

| 关系 | 所有权、约束及读取路径 |
| --- | --- |
| `m72_state` | 键为原有的客户端和公司组合串，正文按空间保存工作快照。启动时按创建顺序逐个恢复。 |
| `employee_spaces`、`employee_sessions` | 空间由上述组合计算。员工可在没有自主工作单时拥有会话，空间独立维护会话和工作版本。空间和员工构成主键，空间和会话编号唯一。 |
| `employee_events` | 引用员工会话，以空间、员工和事件编号去重，每名员工按轮次索引保留最近 128 条。 |
| `employee_removed`、`employee_experience` | 空间和原单编号防止重放。经验按员工和来源唯一，按时间和创建顺序最多取 12 条。移除原单时用触发器回收该单下已遗忘的占位行，保留仍获授权的经验。 |
| `employee_memory_versions`、`employee_memory` | 版本归属员工会话，摘要归属版本目录。按员工和规范化标题唯一。目录只读至多 8 条标题及分类，正文经单独授权读取。遗忘最后一条仍保留新版本。 |
| `employee_work_status` | 空间与编号为主键。根单外键推迟至提交检查，允许先写分项。空间、员工维度分别索引完成标记、负时间戳及编号，按游标取至多 51 条，按根单查共享计数。 |
| `employee_work_payloads` | 版本 2 增加的正文表，按空间和摘要唯一，空间删除时级联清理。见[正文与上限](work-payloads.md)。 |
| `employee_entry_index` | 版本 2 增加的[来源投影](entry-index.md)，外键绑定本空间的根单及长稿。启动从权威数据核对并修复。 |

PostgreSQL 使用 BIGINT 保存毫秒和轮次。编号及游标采用 C 排序规则，保证相同时间下的分页顺序。工作状态的 `closed`、`reverse_time` 由数据库生成。空间快照、员工会话、工作经验用 identity 列保留插入顺序。数据库的 `lastkind` 投影成原有的 `lastKind`。

## 事务与迁移

- `migrateEmployees(db)` 按 employees 版本链安装表、约束、索引和触发器。空库依次安装 v1、v2 和 v3，已有数据库只执行剩余步骤。v3 为员工摘要增加[记忆分类](memory-layers.md)。初始化和导入可复用该入口，无须启动调度或调用模型。导入前停服并备份。迁入时保留原有编号、目录版本及创建顺序，排除计算列，分项与根单须在同一事务内写入。
- 服务启动使用独立事务恢复所有空间，旧内嵌会话和中断单的写入使用保存点。无法核实的模型请求和外部工具保持待核账。恢复失败回滚整个扫描，已成功安装的表结构保留。
- 运行期间，单次提交在同一连接上覆盖会话、移除记录、快照与状态摘要。任一写入或延迟外键检查失败均放弃整次提交。保存记忆时，目录版本与条目一起更新，拒绝过期写入。
- 同一员工库由一个运行服务独占。换库不改变[单员工串行与不同员工并行](unified-sessions.md)。没有分布式任务接管或跨库事务。工作元数据仍按空间保存，正文分离。状态分页、来源查询和记忆标题查询保持独立。需用实际订单规模评估网络往返、恢复时长和内存。
- 回退时停止派工，核对已发送的外部调用及费用，保留两端只读备份，恢复相互匹配的程序和数据，再检查升级后新建或已撤销的记忆。禁止直接把旧副本作为最新工作库。

[PostgreSQL 验证场景](../../tests/employee-postgres.test.mjs)覆盖旧快照迁入、核账、重复事件、隔离、遗忘及事务失败。SQLite 兼容性沿用[会话](../../tests/unified-sessions.test.mjs)、[状态](../../tests/work-status-harness.test.mjs)、[经验](../../tests/experience-store.test.mjs)和[记忆](../../tests/memory-store.test.mjs)分模块验证。
