# 在本机部署独立同步站与 PostgreSQL

使用 [Compose 配置](../../deploy/compose.yaml) 从完整源码启动单个同步站和一个独立 PostgreSQL 实例。适合先在本机验证账号、快照、组织和协作。只在宿主机的 [4400 端口](http://127.0.0.1:4400/) 提供站点。默认的 [个人版](start.md) 无需 Docker。

站点运行 `node server/start.mjs --cloud`。它只提供网页、云端同步、工作节点和支付回调入口。员工自主派工、本机工作区、模型和插件执行仍由本机工作台负责。启动空站不会导入原有 SQLite 文件、[浏览器存档](../architecture/browser-storage.md)或本机凭据。

## 首次启动

准备 Docker Engine、Compose v2、OpenSSL、Node.js 22.13 或更高版本及项目源码。先在仓库根目录执行 `npm ci` 和 `npm run build`，生成 `Consors.html`、`backend/dist/` 与 `shared/dist/` 后再构建镜像。构建使用 [Node.js 官方镜像](https://hub.docker.com/_/node) `22.22.0-bookworm-slim` 和 [PostgreSQL 官方镜像](https://hub.docker.com/_/postgres) `16.11-bookworm`。项目源码包不含镜像。部署前按目标平台核对来源、许可、镜像摘要与更新公告，使用通过验证的版本。

首次初始化时，分别为数据库管理员、应用角色和新账号注册生成随机值。已有部署应沿用原文件。

```sh
(
  set -eu
  umask 077
  mkdir -p .consors
  mkdir .consors/team-secrets
  for name in admin database invite
  do
    openssl rand -hex 32 > ".consors/team-secrets/$name"
    chmod 0444 ".consors/team-secrets/$name"
  done
)
```

目录权限为 `0700`，其中三个文件分别供不同容器用户以只读方式挂载。创建命令遇到同名目录会停止，以保护旧密码。也可以将此私有目录放在仓库外，将 `CONSORS_SECRETS_DIR` 设为它的绝对路径。请单独保管备份。不要提交文件、在聊天里粘贴内容或将它们复制进镜像。

```sh
docker compose -f deploy/compose.yaml config --quiet
docker compose -f deploy/compose.yaml up --build --wait
docker compose -f deploy/compose.yaml ps
node scripts/m31-check.mjs 4400
```

最后一条命令在默认本机地址检查独立站身份和本次连接码。打开 [本机同步站](http://127.0.0.1:4400/)，注册时使用 `invite` 文件中的注册码。用临时账号上传一份虚构公司，重启站点后登录，核对快照列表与指定版本原文。访问方式和限制见[同步协议](../M22-server.md)。

## 服务边界与排错

- [构建文件](../../deploy/Dockerfile)使用预构建页面和锁定的生产依赖。构建上下文由 [.dockerignore](../../.dockerignore) 限定，站点以普通用户运行，根文件系统只读。`/app/.consors` 是临时目录。站点数据保存在 PostgreSQL 卷 `data` 内的 `consors_hosted` 模式中，浏览器本地资料仍由原设备保管。
- 数据库仅加入隔离网络 `storage`。初次启动空卷时，[初始化脚本](../../deploy/init-database.sql)建立非超级用户 `consors_app`，允许其连接指定库并创建所需的模式。数据库探针用该账号通过 TCP 执行 `SELECT 1`。站点只挂载应用密码和注册码。连接地址不含密码。容器内连接使用专用网络，跨主机部署需另行配置传输保护。
- [站点探针](../../deploy/health.mjs)发送不含节点密钥的空命令，检查节点校验路径返回预期拒绝，避免每次健康检查都下载工作台或执行任务。它不验证账号授权与业务写入。若服务不健康，请先查看 `docker compose -f deploy/compose.yaml ps`，分别核对文件可读性、连接参数、数据库初始化状态和端口占用。不要分享未脱敏的日志。
- `CONSORS_CONTAINER=1` 仅适用于独立同步站容器。对外部署须在宿主机配置 HTTPS 反向代理，将 `CONSORS_CLOUD_ORIGIN` 设为完整 HTTPS 源地址，保留原始 Host 和 Origin，再重新创建站点容器。请勿公开本机工作台或数据库。启用外部源地址后，使用该 HTTPS 地址检查站点，回环地址上的 M31 校验会因 Host 不匹配被拒绝。
- 不要把不同部署指向同一卷。应用迁移失败时先保留出错卷，检查备份与版本。PostgreSQL 镜像只在空卷上执行初始化脚本，修改本地密码文件不会重置已有数据库角色。轮换密码时应先停写，同时变更角色密码和挂载文件。

## 备份、恢复与停用

在升级前停止站点和其他写入方。以下示例生成逻辑备份并检查目录清单，执行前请确认有足够的磁盘空间。

```sh
(
  set -eu
  umask 077
  docker compose -f deploy/compose.yaml stop station
  backup=$(mktemp .consors/team-backup.XXXXXXXX)
  docker compose -f deploy/compose.yaml exec -T database \
    pg_dump -U postgres -d consors -Fc > "$backup"
  docker compose -f deploy/compose.yaml exec -T database \
    pg_restore --list < "$backup" > /dev/null
  printf '%s\n' "$backup"
)
```

备份可能包含业务正文和账号数据。请加密转移并记下对应的代码版本、镜像标识和密钥版本。清单校验只检查可读性。建议在隔离环境使用原版代码进行完整恢复演练。

1. 在独立主机或已经停掉旧站的机器上换用未使用过的 Compose 项目名，例如设置 `COMPOSE_PROJECT_NAME=consorsrestore`。准备独立的密钥目录和已核对的备份，指定 `CONSORS_SECRETS_DIR` 与 `BACKUP` 的绝对路径。检查目标为全新卷。
2. 仅启动新数据库，再以应用角色恢复数据。不要在原库上清理或覆盖。

```sh
docker compose -f deploy/compose.yaml up -d --wait database
docker compose -f deploy/compose.yaml exec -T database \
  pg_restore -U postgres -d consors --role=consors_app \
  --no-owner --no-privileges --exit-on-error --single-transaction < "$BACKUP"
docker compose -f deploy/compose.yaml up --build --wait station
```

3. 核对迁移版本、账号登录、成员权限、任务、计费和快照读写。检查已撤销的权限、待核账动作和备份后发生的变更，再恢复流量。回退时使用对应旧版代码与同一时点的数据，避免重复执行外部动作。
4. 日常停用可执行 `docker compose -f deploy/compose.yaml down`。保留命名卷、密钥与备份。`down -v` 会删除卷。

## 验证范围

使用 `make test FILE=tests/team-deploy.test.mjs` 校验构建清单、Compose 解析和隔离服务的 HTTP 探针。缺少 Compose v2 时解析用例跳过。镜像拉取、Linux 构建、容器权限和卷恢复见[本机实测](../acceptance/deployment-follow-up.md)。目标主机的存储条件和外部 HTTPS 仍须实测。

## 自定义同步站端口

默认端口为 4400。如需改用其他空闲端口，同时修改站点的 `CONSORS_CLOUD_PORT` 和回环端口映射，容器内外保持一致。重新构建站点镜像。健康探针读取容器内配置，端口超出 1024 至 65535 时检查失败。见[隔离恢复记录](../acceptance/local-verification.md)。

## 在独立测试站检查办公线程

仅在一次性 Compose 项目里执行。使用新的项目名、临时密钥、空卷和回环端口，禁止指向日常数据库。先按上文启动一台独立站，并确认站点和数据库均健康。测试要求起始时只有站点占用一条应用连接。它在临时容器内启动真实办公线程和两条专用数据库连接，另外使用一个独立的观测连接。无须发布数据库端口。

在完整源码根目录使用与启动站点时相同的项目名和密钥目录。下面的命令只运行一个测试文件。

```sh
docker compose -f deploy/compose.yaml run --rm --no-deps -T \
  -e CONSORS_TEST_OFFICE_SECONDS=300 \
  -v "$PWD/tests/postgres-office-load.test.mjs:/app/tests/postgres-office-load.test.mjs:ro" \
  --entrypoint node station --test --test-concurrency=1 tests/postgres-office-load.test.mjs
```

- 时长可选 1 至 3600 秒，不含启动、锁等待和清理。未设置时跳过。先检查 33 个并发请求的上限，再锁住随机测试模式中的工单表，核对锁等待超时和释放后的读取。只对临时模式加锁。
- 每轮检查工单、值班队列和取消监听器。每 30 轮新建一单，保留最近 8 单并核对员工会话和连接数。员工使用本地演练引擎，不调用模型或外部工具。
- 查看进程常驻内存、主线程堆、办公线程诊断与连接变化。短测只能说明该负载下的表现。结束时关闭两条办公连接并清除随机模式。若进程遭强制终止，测试数据可能残留，应停用整个临时项目并核对专用卷。
- 若默认数据卷报告空间不足，请检查容器运行环境内的磁盘余量。宿主机空间和 Docker 虚拟机空间可能不同。更换存储位置时使用全新测试卷，保留旧卷直至完成备份复核。
