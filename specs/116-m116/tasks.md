<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M116 桌面分发与更新服务 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/desktop-distribution.test.mjs](../../tests/desktop-distribution.test.mjs)
- [tests/desktop-updates.test.mjs](../../tests/desktop-updates.test.mjs)
- [tests/desktop-mac.test.mjs](../../tests/desktop-mac.test.mjs)
- [tests/desktop-windows.test.mjs](../../tests/desktop-windows.test.mjs)

## 逐项记录

### A212 签名分发 · 部分验证

- [x] 核对本机行为。[分发用例](../../tests/desktop-distribution.test.mjs)用离线临时密钥验证两端凭据、安装包摘要、错签拒绝、到期和同版换包保护。Mac 原生拒绝错误发布者
- [ ] 继续复验。缺少正式 Developer ID、Apple 公证配置和 Windows 受信任证书，待核对原生签名、时间戳、许可和干净设备安装
- [查看原始验收记录](../../docs/acceptance/M116-M116.md)

### A213 自动更新服务 · 部分验证

- [x] 核对本机行为。[更新服务](../../tests/desktop-updates.test.mjs)与两端 M115 包内更新模块经本地 HTTPS 代理读回清单和合成包，网页与 Mac 自检共存
- [ ] 继续复验。未使用真实域名、公网 TLS 或正式系统签名包，未在真实客户端完成跨版本自动安装
- [查看原始验收记录](../../docs/acceptance/M116-M116.md)

### A214 发布维护 · 部分验证

- [x] 核对本机行为。[读写隔离与异常用例](../../tests/desktop-distribution.test.mjs)覆盖发布锁、断点恢复、暂停、错误文件、独立校验与站外读回
- [ ] 继续复验。待生产服务器 systemd、DNS、证书轮换、真实监控告警和长期运行复验
- [查看原始验收记录](../../docs/acceptance/M116-M116.md)
