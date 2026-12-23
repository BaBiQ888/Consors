<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M61 订阅与计费 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m61.test.mjs](../../tests/m61.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/organization-layers.test.mjs](../../tests/organization-layers.test.mjs)
- [tests/storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

## 逐项记录

### A80 订阅与成功任务计费 · 部分验证

- [x] 核对本机行为。[m61.test.mjs](../../tests/m61.test.mjs) 交付和计量同进同退，重复回执不增账。未确认不结账，测试密钥验证原始体、时效、重复回调及跨月 CSV。[部署复验](../../docs/acceptance/deployment-follow-up.md)离线核对 Stripe SDK 签名，补测取消后迟到的已付发票、重复回执及重新结账竞争。
- [ ] 继续复验。Stripe 测试商户真实结账、回调和核账
- [查看原始验收记录](../../docs/acceptance/M60-M72.md)
