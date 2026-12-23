# M79.5 双数据库与基础设施接口

[操作与迁移](../../docs/guides/postgres.md) · [团队部署](../../docs/guides/team-deploy.md) · [验收记录](../../docs/acceptance/M79.5-M79.5.md)

## 职责与边界

把存储选择放到进程启动阶段。默认的 SQLite 版本可离线使用，服务端可显式切换 PostgreSQL。两个版本共用工作单、员工决策循环、审批、权限和计费逻辑。单员工继续复用一条长期会话。模型看不到数据库或连接参数。员工按工具授权读取内容，调度队列不能直接发起模型或外部操作。
[工作线程协议](../../backend/src/bootstrap/worker-protocol.ts)限定员工、值班、站点与回调命令的参数。数据库请求由原有工作线程处理，连接中断仍然终止本组服务。

## 入口与依赖

- [启动层](../../backend/src/bootstrap/services.ts)读取[配置](../../backend/src/infrastructure/storage/config.ts)，[统一装配](../../backend/src/bootstrap/wiring.ts)创建员工、值班和组织服务。[本机工具](../../backend/src/modules/tools/local-adapters.ts)只把服务器已绑定的端点交给办公线程。
- [连接池](../../backend/src/infrastructure/storage/postgres.ts)只在 PostgreSQL 路径动态加载固定版本的 pg。[运行组](../../backend/src/bootstrap/postgres-services.ts)把结构化请求交给[工作线程](../../backend/src/bootstrap/service-worker.ts)。[数据库接口](../../backend/src/infrastructure/storage/database.ts)只允许在工作线程等待 SQL。主线程处理 HTTP、异步 I/O 和结果转送，参数及结果仍有序列化开销。
- [本机开发入口](../../deploy/dev-postgres.sh)按源码目录区分 Compose 项目与卷。[开发配置](../../deploy/compose.dev.yaml)只继承团队部署的数据库服务，绑定回环端口，复用应用角色与探针。[初始化](../../deploy/init-dev.sql)另建集成测试库。工作台沿用双进程入口，在独立工作目录运行，仅注入调试端口和本地数据库配置。启动失败即退出，普通工作台和团队部署保持原配置。
- [员工存储](../../backend/src/modules/employees/adapters/postgres.ts)与[共享行仓库](../../backend/src/modules/employees/adapters/employee-rows.ts)保留原会话、记忆和工作状态。[值班存储](../../backend/src/modules/workforce/persistence/postgres.ts)与[分页查询](../../backend/src/modules/workforce/persistence/rows.ts)兼容预算、增量与团队排期。[站点数据](../../backend/src/modules/organization/persistence/schema.ts)保留账号、协作、租约和计费。[临时资源入口](../../backend/src/infrastructure/ports/index.ts)按已验证身份绑定[契约](../../backend/src/infrastructure/ports/contract.ts)和[本地实现](../../backend/src/infrastructure/ports/in-process.ts)。

## 数据与接口

| 域 | SQLite 文件 | PostgreSQL schema | 持久化规则 |
| --- | --- | --- | --- |
| 员工 | harness.sqlite | consors_employees | [M85 升级后 11 张表](../../docs/architecture/employee-postgres.md)按空间和员工唯一，版本变更与记忆内容原子提交 |
| 值班 | duty.sqlite | consors_duty | [5 张基础表与 3 张投影表](../../docs/architecture/duty-postgres.md)维护费用与 512 条增量窗口。批量读取每页至多 128 条 |
| 内置同步 | cloud.sqlite | consors_cloud | [25 张表](../../docs/architecture/organization-postgres.md)覆盖组织权限、租约、付款事件及账号快照 |
| 独立同步 | hosted.sqlite | consors_hosted | 相同结构，单独身份和数据，独立进程只开放同步站功能 |

原有 API、会话和授权编号保持不变。首屏与增量失效时仍可能组装完整账本。长期记忆目录只取标题。工具工作区和交付文件仍走原文件或 SQLite 存储。[浏览器数据清单](../../docs/architecture/browser-storage.md)列出迁移归属，未自动上传。[资源接口](../../docs/architecture/resource-ports.md)提供缓存、唤醒租约、向量检索和对象读写，当前为进程内临时实现，独立限制条目、字节、时间和并发。外接 Redis、BullMQ、pgvector、S3 仍需相应实现与契约复验。

## 关键流程与设计取舍

1. 每域固定一个连接和会话级咨询锁，避免第二个运行时误判中断任务。办公版两组线程分别承载内置同步与员工加值班，合计三条连接。独立站一条连接。每域串行执行 SQL。事务中的读改写不能跨异步调用，嵌套写入使用保存点。需要会话保持，禁止事务级连接复用代理。
2. [SQLite 版本检查](../../backend/src/infrastructure/storage/sqlite-version.ts)识别原始版本 0 与基线 1。PG 每域用 consors_migrations 记录版本，事务中安装新结构，拒绝跳版或降级。固定 schema 限制查询范围，所有业务参数独立绑定。后续版本须保留旧迁移并顺序调用。
3. [停服迁移入口](../../scripts/migrate-storage.mjs)在独立线程使用[只读导入](../../scripts/storage-import.mjs)，依赖顺序固定，校验源表、字段、行数和外键。按行传输、保留 rowid 并校准序列，重算投影。办公三域共用一笔事务。业务表已存在时拒绝写入，首个空 schema 可能保留。运行中的业务域之间没有分布式事务。
4. 每个运行组最多 32 个在途请求，参数序列化后合计最多 32 MiB，取消后直到收到结果才释放配额。单次数据库连接上限 5 秒、锁等待 3 秒、语句 10 秒、客户端查询 12 秒、工作线程等待 16 秒、空闲事务 20 秒。启动上限 60 秒，请求 180 秒后停止该组，停机等待最多 3 秒后终止线程。拒绝重放结果未知的调用。所有配额都是保护上限，不能当作性能测量。

## 异常与验证

- [配置与运行组](../../tests/storage.test.mjs)覆盖拒绝隐式切换、工作线程、取消、关闭及请求上限。[数据库专项](../../tests/postgres.test.mjs)按单域筛选，覆盖事务回滚、版本迁移及[跨域导入](../../tests/transfer-storage.mjs)。[组织对照](../../tests/organization-postgres.test.mjs)、[值班增量](../../tests/ledger-performance.test.mjs)、[单一会话](../../tests/unified-sessions.test.mjs)和[记忆撤权](../../tests/memory-store.test.mjs)单独执行。
- [资源契约](../../tests/resource-ports.test.mjs)验证拒绝越权、过期、替换、背压和释放。[部署检查](../../tests/team-deploy.test.mjs)覆盖 Compose 配置与健康探针。原生多进程锁、跨网络故障、长时间内存曲线和容器恢复另测。
- 数据库失联时拒绝新请求，检查已发模型调用、租约和费用再重启。停服并封存两端数据和版本。按[回退步骤](../../docs/guides/postgres.md)对账后恢复同一时点的备份，重新执行撤权和遗忘，禁止将两边未合并的副本同时设为写入源。

## 非默认端口与恢复

[健康探针](../../deploy/health.mjs)与[独立站配置](../../backend/src/bootstrap/station-settings.ts)共用端口约定，默认 4400。命令行仅访问容器内回环地址，沿用原有 Host 检查。[部署测试](../../tests/team-deploy.test.mjs)在临时端口调用真实命令，另见[隔离复验](../../docs/acceptance/local-verification.md)。

## 独立站同网段复验

[办公线程实测](../../tests/postgres-office-load.test.mjs)只连接隔离 Compose 项目的数据库服务，随机模式隔离员工与值班数据。核对固定连接数、并发拒绝、锁等待、会话复用、滚动删除、资源采样和退出释放。参见[复现步骤](../../docs/guides/team-deploy.md#在独立测试站检查办公线程)。
