<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M40 云端任务 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m40.test.mjs](../../tests/m40.test.mjs)
- [tests/organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

## 逐项记录

### A59 云端任务 · 部分验证

- [x] 核对本机行为。[m40.test.mjs](../../tests/m40.test.mjs) 用可控时钟验证退出后执行、重启恢复和租约过期接管。回环 HTTP 下同账号新会话可取稿和停止，另一个账号读取或停止均返回 404。[部署复验](../../docs/acceptance/deployment-follow-up.md)真实计时，退出并重启后到期任务完成，新会话停止第二单，备份还原及断库恢复后状态一致。自检不再混用重启前后的站点凭证。
- [ ] 继续复验。两台实体设备跨网络接续
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
