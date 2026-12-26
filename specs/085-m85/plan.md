# M85 存储与运行性能治理

[需求](spec.md) · [操作与回退](../../docs/M85.md) · [同量对照与回归](../../docs/acceptance/M85-M85.md)

## 职责与边界

减少来源查询、大文本持久化和同页文件引用的重复开销。工作单、员工授权、工具目录、费用与 M84 订阅仍由平台控制。员工获取本项获准的最新观察并决定下一步。索引只用于展示，不用于决定完成、确认外部调用或跳过审批。保持单员工一个长期会话、跨员工并行。保留旧命令、状态、来源版本和工作区协议。

## 入口与依赖

- [恢复服务](../../backend/src/modules/employees/application/recovery.ts)组装[员工行仓库](../../backend/src/modules/employees/adapters/employee-rows.ts)、[正文存取](../../backend/src/modules/employees/adapters/work-payloads.ts)、[来源索引](../../backend/src/modules/employees/adapters/entry-index.ts)和[工作状态](../../backend/src/modules/employees/adapters/work-status.ts)。驱动差异封装在 [SQLite](../../backend/src/modules/employees/adapters/sqlite.ts) 及 [PostgreSQL](../../backend/src/modules/employees/adapters/postgres.ts) 适配器。
- [来源卡片](../../backend/src/modules/employees/application/entry.ts)按[分支可见性](../../backend/src/modules/employees/application/team-discovery.ts)聚合。应用层生成投影，仓库负责差量写和有序读取。旧存储替身仍可使用 M81 查询路径。
- [文件工作区](../../backend/src/modules/tools/workspace-store.ts)保留版本及配额规则。[迁移入口](../../scripts/storage-import.mjs)复用[版本检查](../../backend/src/infrastructure/storage/sqlite-version.ts)与[跨版本事务](../../backend/src/infrastructure/storage/database.ts)。[探针](../../scripts/check-work-storage.mjs)不接受业务数据库地址。

## 数据与接口

| 存储 | 身份与索引 | 读取、保留及回收 |
| --- | --- | --- |
| m72_state | scope 主键 | 保留元数据、调用号、短文、历史顺序与位置清单。沿用 32 份保留根单和 8 份活跃根单上限 |
| employee_work_payloads | 空间与正文摘要为主键，外键随空间级联删除 | 4,096 至 131,072 字节的有效文本拆出，节省至少八分之一才压缩。完整读取每批至多 32 行，计入重复引用的还原上限 96 MiB。最后一个引用消失后删除 |
| employee_entry_index | 空间与根单为主键，级联引用工作状态，延迟外键引用交稿。按空间、来源类型、来源编号、议题及受理序号倒序查页 | 短卡片与可见长稿引用。查 9 行，至多 8 项进入响应，正文按摘要合并取回。按编号查询时仍核对来源和议题 |
| employee_work_status | 保留最近工作、员工及根单索引 | 延续 M76 游标与版本。普通进度更新只修改可变列，避免重写根单和来源索引键 |
| 工作区文件 | 工作区范围及摘要联合主键 | 最多 8 个工作区、各 6 版。当前页最多 12 个文件和 1 份运行配置。只在本次事务内复用已验证内容，原有引用回收及逻辑配额不变 |

## 关键流程与设计取舍

1. 先验证业务状态并折叠[协作原文](../../backend/src/modules/employees/adapters/review-sources.ts)，然后在同一事务内更新会话、移除标记、正文、快照和两个投影。引用清单绑定空间、根单、任务、员工与字段位置。恢复时先核对正文，再还原协作引用并验证历史与回执。[正文设计](../../docs/architecture/work-payloads.md)列出旧字段兼容和解压上限。
2. 来源版本未变时只读修订。版本变化后定向查[来源索引](../../docs/architecture/entry-index.md)，不带回私有历史或待审批参数。投影跟随事务更新，启动时逐列复核。仅合计溢出的旧单保留错误标记，命中该单的查询提示核对。单项用量非法仍拒绝持久化。
3. [文件仓储](../../docs/architecture/file-storage.md)只取目标版本的引用及唯一正文。改变引用时先建立新引用再清理过期版本，避免误删仍共用的内容。授权和逐文件校验保留。
4. 新索引会增加小库空间和写入成本。当前完整执行仍按空间恢复受限工作树，未新增常驻正文缓存，也未将冷历史独立归档。用[同量基线](../../docs/architecture/storage-probe.md)分别观察完整更新、来源页、状态页、条件命中与收尾资源，不用单个数字外推生产容量。

## 异常与验证

SQLite 在独占事务内升级，出错保留原版。PostgreSQL 空库依次安装两步，旧库只执行缺失步骤。结构安装和全空间恢复分别提交。来源投影可重建，正文损坏不得跳过。导入旧九表或新版十张基础表时逐空间校验，其他域失败也回滚。按[迁移说明](../../docs/architecture/storage-migration.md)停服备份，回退使用配套旧库和程序。

分模块核验[文本上限](../../tests/work-payloads.test.mjs)、[来源隔离与索引](../../tests/entry-index.test.mjs)、[文件生命周期](../../tests/file-storage.test.mjs)、[升级与备份](../../tests/storage-migration.test.mjs)、[员工实际调度](../../tests/storage-recovery.test.mjs)、[跨数据库导入](../../tests/postgres.test.mjs)、[原入口](../../tests/entry-query.test.mjs)及[状态查询](../../tests/work-status-harness.test.mjs)。生产集群故障和长期负载另验。

## 本机复验

隔离原生实例回放到提交位置后停主并提升备库。检查旧租约失效、两个全新进程依次接管及原单记录。详见[操作说明](../../docs/architecture/postgres-recovery.md)。 [验证记录](../../docs/acceptance/local-follow-up.md)

[同网段实测](../../tests/postgres-office-load.test.mjs)用生产 PostgreSQL 驱动和独立办公线程重复读写分离正文的工单，保留 8 份，按 30 轮检查会话复用、上限和连接数。连续短测与长期内存走势分开记录。

## 值班状态索引的进行中定义

值班状态页把"仍在执行或等人处理"的回执排在前面，SQLite 与 PostgreSQL 各自在索引表达式里写了一份状态列表。现两边都从值班领域的 `attentionPhases` 生成。SQLite 生成的索引与查询文本和此前逐字节相同，`INDEXED BY` 照常命中已建索引；PostgreSQL 只少了一处换行，解析后的表达式不变，不需要重建索引。复验：`work-status-duty`、`duty-concurrency`、`duty-postgres`、`ledger-history`、`storage-performance` 各自单独运行，并用脚本对比了上游构建与本次构建生成的 SQL。
