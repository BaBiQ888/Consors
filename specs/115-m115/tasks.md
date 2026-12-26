<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M115 桌面签名与自动更新 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/desktop-updates.test.mjs](../../tests/desktop-updates.test.mjs)
- [tests/desktop-workspace.test.mjs](../../tests/desktop-workspace.test.mjs)
- [tests/m62.test.mjs](../../tests/m62.test.mjs)
- [tests/desktop-mac.test.mjs](../../tests/desktop-mac.test.mjs)

## 逐项记录

### A209 分发签名 · 部分验证

- [x] 核对本机行为。[签名与清单测试](../../tests/desktop-updates.test.mjs)验证缺配置停止、错钥拒绝、候选包被改后停止。Mac 临时签名与镜像校验通过
- [ ] 继续复验。缺 Developer ID、Apple 公证配置与 Windows 签名证书，正式信任链和时间戳待实测
- [查看原始验收记录](../../docs/acceptance/M115-M115.md)

### A210 安装与恢复 · 部分验证

- [x] 核对本机行为。[工作区回归](../../tests/desktop-workspace.test.mjs)覆盖满额迁移与回退，真实桌面服务备份和恢复通过，Mac 原子目录交换保留原版
- [ ] 继续复验。两台干净终端间的正式签名版本升级、权限不足与断电恢复待复验
- [查看原始验收记录](../../docs/acceptance/M115-M115.md)

### A211 自动更新 · 部分验证

- [x] 核对本机行为。[本机测试](../../tests/desktop-updates.test.mjs)用临时密钥和内存响应核对选择、检查、缓存、取消、验签与交接。Mac 图形自检与独立网页共存
- [ ] 继续复验。无正式更新站点，尚未进行公网下载、长时间定时唤醒和真实证书轮换
- [查看原始验收记录](../../docs/acceptance/M115-M115.md)
