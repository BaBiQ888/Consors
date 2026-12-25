# M112 桌面工作区与迁移 · 技术设计

## 职责与边界

同一系统用户重启应用后应找回公司、员工、同一张工作单和已保存的成果。首版以一个本机工作区容纳多家公司。桌面、浏览器、离线页和旧版 Swift 各自保留存档。导入只创建公司副本，跨设备接续沿用原有明确授权。

## 入口与依赖

已在 Apple Silicon Mac 提供[工作区管理](../../docs/M112.md)。[公司页](../../frontend/app/views/CompaniesPage.tsx)从[导入处理](../../frontend/app/hooks/useCompanies.ts)展示[验证后的副本](../../frontend/modules/platform/application/desktopImport.ts)。[管理面板](../../frontend/app/views/DesktopStorage.tsx)通过[桌面接口](../../frontend/infrastructure/transport/desktop.ts)执行整套备份、切换和移除。浏览器不安装该接口。

[桌面启动](../../desktop/web/start.ts)和[页面存储适配](../../desktop/web/workspace.ts)在公司开始轮询前经[管道调用](../../desktop/web/client.ts)核对安装身份。[宿主](../../desktop/src/main.rs)锁定用户目录，[子进程](../../desktop/src/service.rs)只在首次查询工作区状态时启动。[进程入口](../../backend/src/bootstrap/desktop.ts)将维护请求交给[本机工作区控制器](../../backend/src/bootstrap/desktop-runtime.ts)，业务仍通过[原网关适配](../../backend/src/bootstrap/desktop-channel.ts)。[服务装配](../../backend/src/bootstrap/wiring.ts)在关闭前向[值班服务](../../backend/src/modules/workforce/index.ts)和[账本](../../backend/src/modules/workforce/persistence/ledger.ts)核对活跃工作。[文件交付](../../backend/src/modules/tools/desktop.ts)按当前工作目录定位。

对照[浏览器数据清单](../../docs/architecture/browser-storage.md)，从[工作区存储](../../frontend/modules/platform/application/storage.ts)、[安装身份](../../frontend/infrastructure/transport/client.ts)、[值班确认](../../frontend/modules/platform/application/duty.ts)和[公司快照](../../shared/domain/office/snapshot.ts)开始。沿用[服务装配](../../backend/src/bootstrap/services.ts)及员工、值班、文件各自的仓储。

## 数据与接口

| 数据 | 首版写入者 | 恢复条件 |
| --- | --- | --- |
| 公司列表、布局、项目、稿件及待确认编号 | 共用 WorkspaceStore，桌面使用独立、固定应用标识和稳定来源的持久 WebView 存储 | 单写入租约、存档版本、写后回读均有效。应用和安装路径改变后要复验 |
| 安装身份、当前公司、工作区标识 | 桌面首次建档时绑定应用数据目录与页面配置，保存非敏感的配对标记 | 已有数据库但页面身份缺失或不符时停止写入，显示恢复入口，不自动另发身份 |
| 员工会话、长期记忆、工作单、预算、回执和工作文件 | TypeScript 服务写操作系统当前用户应用数据目录内的专用工作区。安装目录只读 | 按原客户端、公司、员工、来源及工单编号检索，复查权限与版本 |
| 模型配置、密钥和临时会话 | 模型连接由服务管理，密钥拟接入系统凭据存储，页面凭据仅本次运行有效 | 备份排除密钥与临时凭据，缺失时提示重新连接，禁止明文降级 |

[工作区仓储](../../backend/src/infrastructure/storage/desktop-workspace.ts)以应用数据目录的 `workspace.json` 为唯一切换点。文件记录格式 1、构建版本、工作区与客户端编号、当前目录编号及初始化状态。每个 `office-<随机编号>` 中的 `page.json` 存放公司原文、编号、随机修订号和 SHA-256。页面写入后，`consors:desktop:pending:v1` 暂记基准修订，串行写入并回读原文，业务发出前等待确认。仅同一身份且修订仍一致时允许补写未提交页面。身份或目录不符时，不生成新身份，不启动业务服务。恢复时每次顺序回读 64 KiB，仅保留一份待传输页面。

[本机文件仓储](../../backend/src/infrastructure/storage/desktop-files.ts)只复制页面、员工库、值班库、工作文件库、应用交付记录和受限的桌面交付目录。排除模型配置、独立同步站、临时会话和其他网页偏好。模型连接文件沿用 M111 限当前用户访问的方案，尚未接入系统钥匙串。云端账号与独立版本不随切换回退。Web 的存储键和协议不变。

每套最多 4096 个文件、1 GiB，另需 16 MiB 空间余量。页面上限 12 MiB，实际受 WebView 配额限制，便携文件上限 8 MiB。单份清单记录文件相对位置、大小与摘要，拒绝链接、未知文件及未完成检查点的日志。副本验证 SQLite、配对关系及待执行工作。校验和用于发现错配或意外损坏。创建上限 12 份，切换时额外保留上一套。删除需确认并核对同版本的其他备份。切换前中断留下的无清单目录不会成为活动工作区，须保留作人工检查。

## 关键流程与设计取舍

1. 新装时区分新建和导入。迁移前在原入口收取交付、核对在途动作，使用原有导出功能。旧 Mac 临时服务窗口必须在退出前导出。已清除的临时存档无法由新客户端重建。
2. 导入前预览公司、版本、材料范围和排除项。校验格式、容量和内容，分配新公司身份，失败时保留原件。不得继承工具授权、登录、密钥、服务账本、长期记忆或在途执行权。重名不合并。
3. 日常保存沿用写前比对、写后回读。确认编号在持久存档可读后才签收服务结果。页面崩溃或回执丢失按原编号核对，费用未知与执行未知分别显示。
4. 升级前冻结写入，停服后把同一时点的存档、配对信息、数据库及文件编入本机恢复集，记录格式、版本、大小和校验值。先预检空间，再逐项复制验证，最后切换。不把本机恢复集当作可分享的公司快照。
5. 恢复时先保留新版本改动，在隔离目录验证备份与身份，再整体切换。配置不匹配、超配额、校验失败均保留现场。禁止混合恢复不同时间点的网页和数据库。保留最近一次验证可用的恢复集，清理额外副本前提示大小和影响。

## 异常与验证

[工作区测试](../../tests/desktop-workspace.test.mjs)覆盖迁移、复制、身份缺失、原单、分块、写入与备份故障。[受控模型](../../tests/desktop.test.mjs)核对调用和费用。[Mac 图形自检](../../tests/desktop-mac.test.mjs)用[隔离页面](../../desktop/web/verify.ts)验证导入预览、整套恢复和身份修复。证据与边界见[验收记录](../../docs/acceptance/M111-M114.md)。

参考[存档保护](../../tests/m28.test.mjs)和[工作恢复](../../tests/storage-recovery.test.mjs)。新增测试覆盖多公司同名员工、服务写入后页面未确认、移动安装包、清除 WebView 数据、无写权限、磁盘满、升级中断及旧版本回退。两次打开须核对原单编号、授权范围和入账次数。导入前后在原 Web 入口比对公司内容及未结工单。
