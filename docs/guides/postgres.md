# 选择数据库与迁移已有数据

默认使用 SQLite。单机使用保留原配置即可。需要统一管理数据库时，可为工作台或独立同步站选用 PostgreSQL。每个域同一时间只允许一个 Consors 服务持有。独立同步站不执行本机员工任务。

## 新建 PostgreSQL 服务

从源码或带有依赖清单的后端包运行 `npm ci --omit=dev --ignore-scripts`。源码开发若需要构建和测试，使用 `npm ci`。准备单独的空数据库和可连接、可创建 schema 的专用非超级用户，启用 PL/pgSQL。使用直接连接或会话级连接池。将下列配置放入本机 `.env.local`，只在服务器上填写自己的地址和密码文件。

```dotenv
CONSORS_STORAGE=postgres
CONSORS_DATABASE_URL=postgresql://consors_app@db.example.invalid:5432/consors?sslmode=verify-full
CONSORS_DATABASE_PASSWORD_FILE=/run/secrets/consors_db
```

密码文件只包含一行密码。也可以用 URL 的编码密码，二者选其一。非本机连接校验服务器证书。只有回环地址与 Compose 私网内的 database 服务允许明文连接。不会将数据库连接参数交给浏览器。配置无效或连接失败时启动失败。办公服务使用 `make backend` 或 `make start`，独立站用 `make cloud`。首次启动会建表。**有旧数据时先迁移，再启动。** 如选用容器，按源码中的团队部署指南准备数据库和密钥。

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

## 回退

员工数据库版本 3 无法用旧版程序直接读取。停止写入并备份 PostgreSQL，核对切换后产生的订单、会话、已发送调用、扣费和遗忘记录。保留有差异的两端副本，完成对账后恢复配套的旧程序、浏览器数据和本地目录。将 `CONSORS_STORAGE` 改为 `sqlite` 并清空两个数据库连接变量。切换后的变化不会自动反向写回 SQLite。重新核对权限和被撤销的记忆后再恢复派工。
