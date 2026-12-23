<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M31 跨设备交接 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m31.test.mjs](../../tests/m31.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/organization-layers.test.mjs](../../tests/organization-layers.test.mjs)
- [tests/split.test.mjs](../../tests/split.test.mjs)

## 逐项记录

### A50 两台设备接续 · 部分验证

- [x] 核对本机行为。[m31.test.mjs](../../tests/m31.test.mjs) 同机两个独立客户端核对连接码，拒绝旧版，合并发布 v3，恢复 v1，撤销指定会话。修复合并后旧复盘遮住新增意见的问题。[部署复验](../../docs/acceptance/deployment-follow-up.md)独立站重启并还原后仍能读到合并版 v3 和原版 v1，已撤会话访问被拒。
- [ ] 继续复验。两台实体设备跨网络接续
- [查看原始验收记录](../../docs/acceptance/M24-M35.md)
