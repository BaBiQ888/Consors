# 选择数据库与迁移已有数据

默认使用 SQLite。单机使用保留原配置即可。需要统一管理数据库时，可为工作台或独立同步站选用 PostgreSQL。每个域同一时间只允许一个 Consors 服务持有。独立同步站不执行本机员工任务。

## 用 Docker 调试本机工作台

仅适用于完整源码。准备本机 Docker、Compose v2（支持 `up --wait-timeout`）、OpenSSL、GNU Make 和 Node.js 22.13+。首次检出先执行 `npm ci` 和 `make build`，随后在仓库根目录执行 `make dev-pg`。数据库就绪后，宿主机启动 API（4498）和[调试工作台](http://127.0.0.1:4499/)。无需改动根目录的 `.env.local`。

| 命令 | 用途 |
| --- | --- |
| `make pg-up` | 只启动开发库，监听 `127.0.0.1:55432`。数据库为 `consors`，角色为 `consors_app` |
| `make pg-shell` | 进入容器中的 psql。工作台首次启动后执行 `\dn`，应能看到 `consors_cloud`、`consors_employees` 和 `consors_duty`。用 `\q` 退出 |
| `make pg-test` | 在独立的 `consors_test` 库运行存储模块的两项 PG 集成用例。仅使用合成账号和工单，结束时清理随机测试 schema。确认通过 2 项且没有跳过 |
| `make pg-stop` | 先用 Ctrl+C 退出工作台，再停数据库，保留卷和本机密码。下次仍用 `make dev-pg` |

开发库从空卷开始，不自动导入 SQLite、模型配置或浏览器存档。左上角公司菜单选择“导入存档”，可试用源码中的 `docs/examples/M7-成长示例.json`。导入的公司属于当前浏览器，验证服务端写入请使用 `make pg-test`。调试工作目录为 `.consors/pg-dev/office`，仅使用合成材料。需要模型时单独配置测试连接。

首次启动在 `.consors/pg-dev/secrets` 生成随机密码。请保管该目录，勿提交或分享。Compose 项目名取决于仓库绝对路径，移动目录会改变卷名。端口冲突、容器未就绪或密码缺失时先检查 Docker 上下文、端口和原密码文件，不要删除已有卷。要回到原工作台，停掉调试服务后执行 `make dev`。两边的数据不会自动合并。

## 新建 PostgreSQL 服务

从源码或带有依赖清单的后端包运行 `npm ci --omit=dev --ignore-scripts`。源码开发若需要构建和测试，使用 `npm ci`。准备单独的空数据库和可连接、可创建 schema 的专用非超级用户，启用 PL/pgSQL。使用直接连接或会话级连接池。将下列配置放入本机 `.env.local`，只在服务器上填写自己的地址和密码文件。

```dotenv
CONSORS_STORAGE=postgres
CONSORS_DATABASE_URL=postgresql://consors_app@db.example.invalid:5432/consors?sslmode=verify-full
CONSORS_DATABASE_PASSWORD_FILE=/run/secrets/consors_db
```

密码文件只包含一行密码。也可以用 URL 的编码密码，二者选其一。非本机连接校验服务器证书。只有回环地址与 Compose 私网内的 database 服务允许明文连接。不会将数据库连接参数交给浏览器。配置无效或连接失败时启动失败。办公服务使用 `make backend` 或 `make start`，独立站用 `make cloud`。首次启动会建表。**有旧数据时先迁移，再启动。** 如选用容器，按源码中的团队部署指南准备数据库和密钥。

## 控制连接数与检查故障

配置在服务启动时读取，修改前先停服并核对在途工作。每个业务域独占一条连接，连接固定到服务关闭。平台按连接池分别应用下面两个设置。

| 配置 | 默认行为 | 适用范围 |
| --- | --- | --- |
| `CONSORS_PG_POOL_MAX` | 每个池按本池的域数设置上限 | 正整数，上限 64，不能小于池内域数。工作台同时使用一个单域池和一个双域池，因此显式设置至少为 2。独立站至少为 1 |
| `CONSORS_PG_PROBE_MS` | 每 15,000 毫秒检查一次 | 1,000 到 300,000 毫秒的整数。探测复用空闲连接，跳过业务查询和事务 |

工作台常驻三条连接，独立站另用一条。调高上限不会增加员工并发。迁移程序另行占用连接，预留监控、备份及维护用量。低于下限时启动失败。连接故障会阻止故障组继续处理请求。请先排除网络、连接耗尽和权限异常，核实旧进程已经退出、对应会话锁已经释放，再重启。针对待核账工作，先取得外部回执，避免重复派发。详见[连接探测](../architecture/postgres-health.md)与[故障复验](../architecture/postgres-recovery.md)。

## 从 SQLite 迁移

1. 核对待执行任务、外部动作、付款和费用，停止工作台或独立站。导出浏览器公司存档。复制停服后的完整数据目录，保留数据库及可能存在的 WAL 等伴随文件。另留一份原始备份。迁移仅访问本机副本。不要复制运行中的数据库。员工库支持 M79 至 M84 的完整九表结构、M85 的版本 2 结构和 M90 的版本 3 结构。版本 3 还须保留[记忆分类](../architecture/memory-layers.md)列。版本 2 和 3 必须同时保留正文表与入口索引表，单独复制工作快照会丢失大段原文和历史。其他域仍需有 M79 完整结构。更早版本先在隔离环境验证升级。
2. 准备空的 PostgreSQL 目标库，配置上述环境变量。禁止服务在迁移时接单。根据实际使用方式执行以下一条命令，备份目录应直接包含数据库文件。

```sh
make migrate-db MODE=office BACKUP="/path/to/office-backup"
```

工作台同时导入 `cloud.sqlite`、`harness.sqlite`、`duty.sqlite`。独立同步站只导入 `hosted.sqlite`，使用以下命令。

```sh
make migrate-db MODE=hosted BACKUP="/path/to/station-backup"
```

3. 查看报告。办公三域应分别显示 25、10、5 张业务表。旧版员工源库对应 25、9、5 张。独立站应为 25 张。空表也会计数。入口索引在启动时重建，不计入报告。参见[备份与导入核验](../architecture/storage-migration.md)。对照源库确认账号、员工会话编号、偏好、记忆标题、分类与版本、任务状态、预算和费用。检查排期、未决工具和模型调用后再开放流量。首次启动可能恢复待办，切换前须确认旧服务已停止。
4. 原有公司存档、浏览器身份、本地工具工作区、文件和交付件单独保留。它们不会随这个命令上传。迁移不会删除源库。缺表、重复导入、无效数据和孤立引用会使导入失败。连接中断时先检查目标是否提交，禁止盲目重试。

## 从 PostgreSQL 备份恢复

1. 停止派工、排期和所有写入，记录未决调用和账本截止点。备份完整专用数据库，另存交付件、配置、必要的角色授权及浏览器存档。命令以下方的独立连接配置为例，口令使用受保护的 libpq 密码文件，避免进入命令参数和历史。
2. 准备两份不同的 libpq 服务配置。下例中的 `consors_source` 指向已停写的源库，`consors_restore` 指向为演练新建的空库。先确认数据库名称和连接身份，备份文件放在权限受限的空目录。只恢复可信来源的备份。

```sh
umask 077
PGSERVICE=consors_source pg_dump --format=custom --file=office.dump
pg_restore --list office.dump
pg_restore --dbname='service=consors_restore' --single-transaction --no-owner --no-privileges office.dump
```

3. 在恢复库重新核对所有权和必要授权。逐域检查迁移版本、员工会话和事件去重、外部回执编号、长正文关联、计费、记忆版本与遗忘记录。恢复演练保持外部工具和模型隔离，禁止两份副本同时处理相同订单。单个数据库的备份不能恢复本地文件或撤销已发生的外部动作。
4. 先对账并处理备份后增量，再切换唯一写入服务。若恢复失败，保留原库和备份，在新的空库排查。不要直接对正在使用的库执行覆盖恢复。使用[隔离故障复验](../architecture/postgres-recovery.md)可在本机临时库测试一次员工域断流和备份恢复。

## 回退

员工数据库版本 3 无法用旧版程序直接读取。停止写入并备份 PostgreSQL，核对切换后产生的订单、会话、已发送调用、扣费和遗忘记录。保留有差异的两端副本，完成对账后恢复配套的旧程序、浏览器数据和本地目录。将 `CONSORS_STORAGE` 改为 `sqlite` 并清空两个数据库连接变量。切换后的变化不会自动反向写回 SQLite。重新核对权限和被撤销的记忆后再恢复派工。
