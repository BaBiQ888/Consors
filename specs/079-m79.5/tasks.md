<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M79.5 双数据库与基础设施接口 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/storage.test.mjs](../../tests/storage.test.mjs)
- [tests/postgres.test.mjs](../../tests/postgres.test.mjs)
- [tests/organization-postgres.test.mjs](../../tests/organization-postgres.test.mjs)
- [tests/ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)
- [tests/unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)
- [tests/memory-store.test.mjs](../../tests/memory-store.test.mjs)
- [tests/resource-ports.test.mjs](../../tests/resource-ports.test.mjs)
- [tests/team-deploy.test.mjs](../../tests/team-deploy.test.mjs)
- [tests/postgres-office-load.test.mjs](../../tests/postgres-office-load.test.mjs)

## 逐项记录

### A113 双库与迁移 · 本机通过

- [x] 核对本机行为。[三域数据库和迁移](../../tests/postgres.test.mjs)验证同一员工、记忆撤销、费用、权限和导入回滚。[服务](../../tests/storage.test.mjs)验证启动和错误语义。[隔离复验](../../docs/acceptance/local-verification.md)用 PostgreSQL 15.15 实跑四域、双进程争锁、断流和接管。
- 验证边界。临时单实例，未测生产主备集群
- [查看原始验收记录](../../docs/acceptance/M79.5-M79.5.md)

### A114 资源接口与背压 · 本机通过

- [x] 核对本机行为。[资源专项](../../tests/resource-ports.test.mjs)验证临时实现、注入替换、隔离、超时和过载。[浏览器清单](../../docs/architecture/browser-storage.md)记录归属及迁移顺序。
- 验证边界。范围为接口和临时实现。远端适配器单独立项
- [查看原始验收记录](../../docs/acceptance/M79.5-M79.5.md)

### A115 部署与运行 · 本机通过

- [x] 核对本机行为。[独立站](../../tests/team-deploy.test.mjs)验证配置、权限与探针，服务进程与旧库迁移命令单独联调。[隔离复验](../../docs/acceptance/local-verification.md)通过非默认端口启动独立站，核对探针、新目录备份还原、会话和存档版本。[部署复验](../../docs/acceptance/deployment-follow-up.md)PostgreSQL 16.11 两个隔离项目完成探针、备份还原和断库恢复。[办公线程](../../tests/postgres-office-load.test.mjs)实测连接限制、锁超时及五分钟资源采样。
- 验证边界。命名卷由本机临时目录承载。默认卷空间不足，生产网络与长期压力另验
- [查看原始验收记录](../../docs/acceptance/M79.5-M79.5.md)
