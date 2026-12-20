# 隔离环境复验记录

2026-12-20 · Consors 0.100.2 · macOS arm64 · Node.js 23.8.0 · [逐项清单](README.md)

本轮从 40 项部分验证开始，9 项补齐本机证据，31 项仍缺外部或长期证据。按原验收条件判断，未降低标准。仅使用合成材料、临时账号和私有目录。未调用付费模型、发送真实消息、创建外部日程或发起支付。

## 本机通过的 9 项

| 编号 | 新证据 | 覆盖边界 |
| --- | --- | --- |
| [A63](M36-M47.md) | Python 3.13 与 Node.js 22 的真实容器均算出中位数 120，文件中的合计为 420 | 内置统计依赖，禁网、只读根文件系统，不挂载主机目录 |
| [A68](M48-M59.md) | Chrome 完成演练登录、刷新、查询、上传下载和新会话重置。匿名页执行脚本，专用可见窗口一次读取同源 CSV，关闭后旧票据失效 | 真实浏览器，合成页面。未接触个人浏览器配置或外部业务账号 |
| [A69](M48-M59.md) | 重开 SQLite 工作区后由 Python 统计选定报告的字节数。仅一个输入，产物保存后重开一致，拒绝票据重放与旧版本写入 | 临时工作区，内置统计依赖 1.0.0 |
| [A113](M79.5-M79.5.md) | PostgreSQL 四域通过，办公组与站点实跑。临时中继断流后释放旧锁，另一进程接管 | 临时单实例，未模拟生产主备集群 |
| [A148](M90-M90.md) | 原生员工域和跨库导入通过。覆盖中断回滚、分类、隔离、遗忘及拒绝重复导入 | 与 A113 共用员工和跨库用例 |
| [A150](M91-M91.md) | 进程争锁、连接中断、索引计划、逻辑备份还原和再次重启通过。未决调用只保留一次回执和一次未知用量 | 断流只作用于临时中继 |
| [A162](M96-M96.md) | 匿名 Chrome 页先计算 33。换成口令表单后，浏览器先断开再通知本人，结果没有正文或会话票据 | 接管止于请求本人操作，未代填口令 |
| [A163](M96-M96.md) | 访达显示本单文本，拒绝覆盖和越界路径。容器实算 10、23 的合计 33 和中位数 16.5，结束后无新增容器 | 仅临时文本和受控数字 |
| [A164](M96-M96.md) | 启动中取消后，Chrome 测试进程号已不存在，可重开会话。观察到容器运行再中断，容器列表恢复，票据作废 | 撤权、超时、关闭失败和未知回执另用受控响应核对 |

## 发现及修复

- [匿名会话](../../backend/src/modules/tools/browser.ts)原先在启动期间取消时先返回、后清理。新增测试复现了启动尚未结束就报告取消。现在等启动和关闭完成后再释放名额，关闭出错时提示本人核对。
- [专用窗口](../../backend/src/modules/tools/window.ts)原先忽略关闭错误，[页面](../../frontend/modules/tools/views/DynamicBrowserWindow.tsx)也会把缺失回执记作成功。现在共用关闭结果，清除票据和 CSV 预览，只有肯定回执才记成功。已分别覆盖后端关闭异常和页面收到空回执。
- [站点探针](../../deploy/health.mjs)原先固定访问 4400。现在读取与服务一致的端口，默认仍为 4400。复验了非默认端口和非法端口，探针只发送应被拒绝的空请求。

## 还需复验的 31 项

| 编号 | 本轮核对 | 缺少的证据 |
| --- | --- | --- |
| A41、A50、A59、A171 | 独立站两个会话、合并与版本恢复、退出后执行、补料唤醒原单和撤销权限 | 两台实体设备在受控跨网条件下退出、续办、恢复。A41 还需公网部署 |
| A49、A137、A156、A157 | 回环模型的用量缺失、错误输出、审批与账单错配。三份受控开馆样例交付两份、求助一次 | 逐例授权的模型、预算和独立实扣凭证。缓存还需命中、留存、隔离与收益对照 |
| A89、A90、A93、A96、A99、A102、A105、A108、A111 | 对照[既有真实样例](office-fixes.md)及各模块验收表。已见单次工具调用和无权时求助，不能推及所有模型与任务 | 多组材料下实测选人、规划、查证、转派、返工和旧稿授权，逐例核对输出隐私、用量与实账 |
| A115 | 容器健康、备份还原和登录读回通过，详见下文 | 指定 PostgreSQL 16.11、Docker 命名卷、生产网络与长期压力 |
| A118、A121、A124、A127、A130、A133 | 共享员工库通过原生进程争锁、断流和接管。原有业务测试继续保留各自的边界 | 入口重放、周期派工、邀请、工具投递和唤醒积压各自的在途故障，相关实账或长期负载。A133 还需主备切换、生产连接池和内存走势 |
| A155 | 隔离短测 20 秒共 40 批、164 轮，错误 0，告警恢复，无时钟缺口，sevenDays 为 false | 在独占测试主机连续采样七天并复核趋势，见[监测说明](../M93.md) |
| A56、A165、A167 | 验证草稿、日历文件、目标锁定、重复发送拦截及 Office 文件往返 | 使用获准的测试仓库、群、邮箱和日历做真实收发与导入。A167 还需原生排版 |
| A77 | 分别预览、批准写入，再授权系统打开两份样例，拒绝重放。Word 和 Excel 生成打开锁文件，系统文本转换读回 Word 中文及数字 | 两次 AppleEvent 均超时，未确认原生编辑、字体及分页 |
| A80 | 受控回调覆盖超时、乱序、重复及账单不匹配 | Stripe 测试商户的实际结账、回调与核账 |
| A81 | arm64 本机临时签名构建、签名检查及资源自检通过 | 实际菜单栏恢复、系统通知送达、正式签名安装与更新 |

## 复验方法

先运行 `npm run build`。下表文件均位于 tests 目录，命令为 `npm run test:module -- tests/文件名`，筛选文字作为单独的第二个参数。每次只执行一行，文件并发为 1。不同入口共用的证据不重复计为验收项。以下为最后一次结果，所选用例没有跳过。未运行全量回归。

| 文件 | 选择依据或筛选文字 | 通过 |
| --- | --- | ---: |
| [postgres.test.mjs](../../tests/postgres.test.mjs) | 四域迁移及跨库导入 | 4 |
| [storage.test.mjs](../../tests/storage.test.mjs) | `PG` | 2 |
| [postgres-recovery.test.mjs](../../tests/postgres-recovery.test.mjs) | 原生恢复、门禁、离线夹具 | 3 |
| [team-deploy.test.mjs](../../tests/team-deploy.test.mjs) | 镜像、Compose 与探针 | 3 |
| [m49.test.mjs](../../tests/m49.test.mjs) | 启动中取消、动态页面和会话 | 11 |
| [window.test.mjs](../../tests/window.test.mjs) | 专用窗口、关闭异常和页面交接 | 4 |
| [chromium.test.mjs](../../tests/chromium.test.mjs) | `CONSORS_TEST_CHROMIUM=1`，含可见窗口 | 3 |
| [m50.test.mjs](../../tests/m50.test.mjs) | `CONSORS_TEST_DOCKER=1`，重开与产物 | 8 |
| [m96.test.mjs](../../tests/m96.test.mjs) | `CONSORS_TEST_DOCKER=1 CONSORS_TEST_FINDER=1`，容器与访达 | 8 |
| [m31.test.mjs](../../tests/m31.test.mjs) | `two independent UI clients` | 1 |
| [m40.test.mjs](../../tests/m40.test.mjs) | `isolated HTTP station` | 1 |
| [device-work.test.mjs](../../tests/device-work.test.mjs) | `同账号跨设备\|两个独立页面` | 2 |
| [m30.test.mjs](../../tests/m30.test.mjs) | `Pi and SQLite\|固定样例\|HTTP 401\|unknown prices` | 4 |
| [route-evaluation.test.mjs](../../tests/route-evaluation.test.mjs) | 审批、缓存和离线账单 | 6 |
| [m37.test.mjs](../../tests/m37.test.mjs) | `EML\|calendar\|GitHub queries\|Feishu\|WeCom` | 6 |
| [m61.test.mjs](../../tests/m61.test.mjs) | `结账超时\|金额与客户\|缺少配置` | 3 |
| [m97.test.mjs](../../tests/m97.test.mjs) | `A165\|A167` | 5 |
| [specs.test.mjs](../../tests/specs.test.mjs) | 证据和设计校验 | 1 |
| [design-index.test.mjs](../../tests/design-index.test.mjs) | 离线手册、筛选及反向引用 | 3 |

浏览器与容器还分别执行了 `npm run check:browser` 和 `npm run check:runtime`。镜像使用 [M44](../M44.md) 的两个默认标签，本机短 ID 分别是 `084a483ab8a7` 和 `1c79bbe46285`。额外单独执行 `node scripts/evaluate.mjs --mode=controlled --case=all`、`node scripts/monitor-soak.mjs --seconds=20 --interval-ms=500 --inject` 和 `npm run build:mac -- --out 临时目录/ConsorsCheck.app`。桌面文件通过 [M58](../M58.md) 预览、写入并单独打开，使用 `textutil -convert txt -stdout` 核对合成 Word 稿。

另执行 `npm run specs:sync`、`npm run architecture`、`npm run check`，重建并校验了需求与依赖索引。`npm run check:package` 检查了 1,899 个本地输入，未生成压缩包。

### 数据库与独立站

1. 按[临时库要求](../architecture/postgres-recovery.md)创建只监听回环地址的 PostgreSQL 15.15 容器，使用独立非超级用户和随机口令。仅测试进程设置 `CONSORS_TEST_DATABASE_URL`，备份工具使用 15 系列。三个数据库测试文件分别完成后，随机测试 schema 剩余 0 个。
2. 按[部署指南](../guides/team-deploy.md)在独立 Compose 项目构建站点。Docker 磁盘空间不足以解压指定 16.11 镜像。本次临时配置改用 `postgres:15-alpine`，挂载空白私有目录，将站点和回环映射改为同一个空闲端口，关闭自动重启。仓库正式部署配置未变。
3. 通过 `docker compose up -d --wait --build station` 和站内 `node deploy/health.mjs` 验证健康状态。调用 [checkJobs](../../scripts/m40-check.mjs) 核对独立站与工作队列，注册合成账号，上传版本 1，第二会话登录并读回，再退出并验证 401。
4. 停站后按指南执行 `pg_dump -Fc` 和 `pg_restore --list`，停库。第二个项目使用全新空目录，先只启数据库，按应用角色单事务还原，再启站。比对原始存档、版本、连接和登录退出结果。首次检查误把连接码视为持久标识，按 [M31](../M31.md) 复核后确认重启换码，同一新进程的两次查询一致。
5. 已清理测试容器、网络、临时数据库与密钥。未修改现有站点、工作区数据或生产配置。回退代码时同步回退服务、页面与探针，再重建站点镜像。本轮无数据表变更。
