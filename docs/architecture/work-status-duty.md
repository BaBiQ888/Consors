# M76 值班工作状态

[持续运行](../../specs/005-m05/plan.md) · [后台团队](../../specs/029-m29/plan.md) · [历史回执](ledger-history.md) · [自主工作单](work-status-harness.md) · [统一工作状态](../../specs/076-m76/plan.md)

## 来源和边界

[值班服务](../../backend/src/modules/workforce/application/duty.ts)仍由调度、员工会话和授权票据决定谁执行下一步。工作状态查询只读当前客户端及公司的值班回执。它不会申请员工执行位置、创建第二份任务、确认收件、核账、续跑、停止或追加模型调用。处理待核对、补料和预算时仍走原有命令及授权检查。

按工作编号展示一份值班回执。自主单每轮模型产生的计费回执在此排除，用户在自主单上查看对应工作，费用按原账本核对。没有执行人的抢先停止标记也不参与工作列表，避免它被当成真实员工工作。团队按员工请求列出，某一步返回成功不能证明整组已交付。离线工作区没有这份服务端回执。

## 阶段和归属

- 入口 `private`、`agent`、`audit`、`mission`、`delegate`、`reply`、`revision`、`article`、`cover` 沿用真实票据。团队请求通过 `teamRun` 字段标成 `team`，周期任务通过 `cycle` 标成 `schedule`。旧 `reply` 没有独立的渠道字段，无法细分群聊与会议，不能从正文推断。主管托管及目标派工的总票据指向负责人，不虚构成员逐步进度。
- 编辑提交正文检查点时，`article` 在 `designing` 以及带检查点的 `queued` 阶段按设计师和 `cover` 展示。[调度器](../../backend/src/modules/workforce/application/dispatch.ts)也按检查点领取工作。整单结束后归原编辑，即使失败时仍保留正文检查点。收件清除检查点不会再次切换归属。直接提交的 `cover` 自始至终归票据员工。
- `active=1` 包含排队、执行、模型请求、封面设计、待预算、待补资料和待核对回执，依次为 `queued`、`running`、`calling`、`designing`、`budget`、`needsInput`、`uncertain`。`active=0` 包含 `done`、`failed`、`cancelled`。该分组只决定展示顺序。待补资料和待核对的单次请求已停止执行，不占用员工执行位置。停止后不接纳迟到结果，中断时已发出且缺少检查点的请求待核对，读取状态不会重发。

## 查询与版本

[内部查询接口](../../backend/src/modules/workforce/application/work-status.ts)在当前进程同步调用。调用方先核对客户端与公司。`owner` 可选，按当前执行人编号精确匹配。`limit` 必填，取 1 至 51，供[合并服务](../../backend/src/modules/employees/application/work-status.ts)最多显示 50 条并多读一条判断下一页。

| 方法 | 读取范围 |
| --- | --- |
| `workStatusRevision({client, company, owner?, limit})` | 取空间版本，返回摘要字符串。未变化时上层可以跳过两边的列表。 |
| `workStatus({client, company, owner?, limit, before?})` | 返回 `{revision, items}`。每项只含 `id`、`owner`、`kind`、`status`、`updated` 和有效时的 `target`。标识最长 64 个 ASCII 字符，类型和阶段按枚举检查。 |

先列出 `active=1`，组内按更新毫秒降序、工作编号按二进制升序。下一页从 `before={active, updated, id}` 之后开始，排除边界项。合并服务分别保存两种来源实际展示过的最后位置，验证游标签名与合并版本。变化时需刷新第一页。值班侧不持有翻页会话，不返回正文、消息、票据、检查点、偏好、模型配置或用量明细。

版本绑定[账本](../../backend/src/modules/workforce/persistence/ledger.ts)连接代次、客户端与公司的空间、空间修订号、员工条件和条数。位置不参与版本计算。服务重启使旧版本失效。沿用同一连接的 `observe()` 触发器与事务，原有收件及增量协议保持不变。

- `runs`、`limits`、`schedules`、`team_runs` 插入或更新使用新行空间，删除使用旧行空间。更新检查点与归属会同时使该公司所有员工的查询失效，避免旧员工页残留工作。同公司其他写入可能触发额外刷新，其他空间不受影响。
- 有效 `ack` 只对票据已释放且尚有结果或检查点的行执行更新。即使摘要未变，修订号也会前进。重复收件和执行中票据不触发这次更新。状态查询本身不收件、不删除回执。

## 查询成本与升级

[SQLite 适配器](../../backend/src/modules/workforce/persistence/work-status.ts)保留 `runs(space, id)` 主键，不新建表、外键或数据文件。两个部分表达式索引排除自主调用及无主标记。`duty_work_position` 按空间和排序键定位，`duty_owner_position` 在两者间增加执行人。排序键依次拼接分组反值、最大安全整数减更新时间的 16 位十进制数和编号，因此同毫秒也能直接寻址。更新排序或归属表达式时须在升级事务内重建相应索引。

旧库首次打开时在原初始化事务内扫描现有回执建索引，需预留建索引的时间、磁盘和后续写入维护成本。常规查询复用当前连接的四条预编译语句，分别覆盖公司、员工的首屏与翻页。读取仅投影本页字段，不对全账本执行应用层反序列化，不另设缓存、计时器或监听器。关闭服务时随原账本释放。

升级前停服并备份整库，初始化失败时关闭连接并核对磁盘与账本。仅回退值班查询代码时可保留两条索引，旧查询无需读取它们。若要回收索引，停服备份后用匹配的旧程序与账本，再删除上述两个索引。核对升级期间已发请求及收件记录，避免因恢复旧备份而重复调用。

## 模块验收

单独执行 `node --test --test-concurrency=1 tests/work-status-duty.test.mjs`。[模块用例](../../tests/work-status-duty.test.mjs)覆盖预算恢复、模型请求中止及迟到回执、执行人筛选、字段隔离、跨组翻页、版本失效和旧库升级。2,000 条同毫秒合成回执下用 `EXPLAIN QUERY PLAN` 验证两种翻页都按对应索引范围查找，无临时排序树。此样本不衡量长期写入成本、设备吞吐或真实模型延迟。
