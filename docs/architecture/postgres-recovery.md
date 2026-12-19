# M91 PostgreSQL 争用、断流和备份恢复复验

[运维指南](../guides/postgres.md) · [连接生命周期](postgres-health.md) · [员工存储](employee-postgres.md) · [原生测试](../../tests/postgres-recovery.test.mjs)

## 入口与隔离

使用独立、可丢弃的回环 PostgreSQL 实例和专用账号，允许创建 schema 及使用 PL/pgSQL。建议使用非超级用户。要求数据库名为 `consors_test` 或以 `consors_test_` 开头并只含小写字母、数字、下划线。服务端、`pg_dump` 和 `pg_restore` 使用匹配的大版本。确保两项客户端工具都在 PATH 中。

通过独立测试进程的受保护环境提供 `CONSORS_TEST_DATABASE_URL`，包含账号、编码后的临时口令、`127.0.0.1`、端口和指定的库名，使用回环明文连接。禁止传入真实服务的连接、生产副本或客户材料。该入口不回读 `CONSORS_DATABASE_URL`。未提供测试地址时，数据库场景跳过，仅运行地址校验和共用恢复夹具的 SQLite 校验。跳过不能作为原生通过的证据。

在项目根目录先运行 `make build`，再单独执行以下命令。

```sh
make test FILE=tests/postgres-recovery.test.mjs
```

仅执行 `make test FILE=tests/postgres-recovery.test.mjs PATTERN='隔离门禁'` 可离线检查地址限制。验证 M90 的升级和跨库导入需另行串行执行 `make test FILE=tests/postgres.test.mjs PATTERN='PG · employees|PG · cloud'`。

## 证据链

| 阶段 | 预期结果 |
| --- | --- |
| 打开临时员工域 | 生成随机前缀，检查连接目标并新建独立 schema。[租用连接](../../backend/src/infrastructure/storage/postgres.ts)只在收到合法测试前缀时支持重新打开。探测通过，pg_locks 中对应会话级锁恰有一条 |
| 两个进程访问同一员工 | 首进程提交一次会话事件和合成的在途模型请求。另一进程对相同员工域申请锁，必须明确返回占用错误。认证失败或业务异常不计为互斥成功 |
| 断流 | 仅断开首进程测试中继持有的 TCP 连接，不结束服务器上的其他会话。检查故障只通知一次、租用连接归零、服务端锁释放 |
| 重新获取 | 新进程读取相同员工，重放相同事件不会增加轮次。[恢复策略](../../backend/src/modules/employees/application/recovery-policy.ts)将未决模型请求标为待核账，保留一次未知用量和一次恢复记录 |
| 备份和还原 | 用 pg_dump 仅归档本次合成 schema，原 schema 改名留存。用 pg_restore 在事务中恢复到原名字，重新打开，再核对会话编号、事件主键、回执、未知用量、状态和锁释放 |

测试只在独立事务中关闭顺序扫描，用 EXPLAIN 检查员工事件的主键或时间索引可用，不将单行计划推断为生产吞吐。工作线程按仓储协议实际执行 SQL，模型请求仅构造在途快照。没有真实模型调用或扣费。争用发生在员工业务域级，未验证不同进程同时写同一域。

## 资源与故障边界

运行时一个观察连接、一条中继和至多一个并发争用进程。工作线程等待 20 秒，子进程等待 30 秒，两个备份命令各限 20 秒，整项测试上限 180 秒。程序关闭自己的中继、连接和子进程，删除本次临时目录与测试拥有的 schema。发生宿主机崩溃、强制中止或数据库失联时，请销毁本次独立临时实例并检查临时目录，避免清理其他测试的对象。

本项测试覆盖员工域单独备份。真实部署需遵循[完整备份与恢复](../guides/postgres.md)，对齐所有业务域、授权、账本与本地交付文件。服务器进程崩溃、跨地域切换、长期压力和真实外部服务须另行复验。
