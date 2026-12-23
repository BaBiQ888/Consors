<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M22 云端同步 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m22.test.mjs](../../tests/m22.test.mjs)
- [tests/expansion.test.mjs](../../tests/expansion.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/organization-layers.test.mjs](../../tests/organization-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)
- [tests/service-resources.test.mjs](../../tests/service-resources.test.mjs)

## 逐项记录

### A41 云端同步 · 部分验证

- [x] 核对本机行为。[m22.test.mjs](../../tests/m22.test.mjs)、[cloud.test.mjs](../../tests/cloud.test.mjs) 和 [expansion.test.mjs](../../tests/expansion.test.mjs) 验证账号隔离、回环 HTTP 双客户端拉取更新、旧版冲突保留本地、关页与重启巡检。[部署复验](../../docs/acceptance/deployment-follow-up.md)用 PostgreSQL 16.11 多会话复核快照隔离、退出后的巡检和备份还原。
- [ ] 继续复验。两台实体设备跨网络接续，公网部署
- [查看原始验收记录](../../docs/acceptance/M12-M23.md)
