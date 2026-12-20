<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M99 多设备工作台、远程运行与统一账号体验 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/device-work.test.mjs](../../tests/device-work.test.mjs)
- [tests/m68.test.mjs](../../tests/m68.test.mjs)
- [tests/m31.test.mjs](../../tests/m31.test.mjs)

## 逐项记录

### A171 原单跨设备查看与继续 · 部分验证

- [x] 核对本机行为。[模块测试](../../tests/device-work.test.mjs)使用独立的模拟浏览器页面，从云端同步面板授权、查看并撤回原单。临时员工服务在补料后沿用原会话，未获授权的访问被拒。[本机复验](../../docs/acceptance/local-follow-up.md)同机 Chrome 隔离上下文关闭原页面后补料，沿原会话完成。撤销登录刷新后清空结果，跨页撤销后清除过时提示。
- [ ] 继续复验。仍需两台实体设备通过受控跨网络连接验证原页退出和恢复
- [查看原始验收记录](../../docs/acceptance/M99-M99.md)

### A172 补料审批与离线冲突 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/device-work.test.mjs)验证过期补料版本不能覆盖新状态，草稿须重核。审批经受限端口，M68 另验签名和单次确认。
- 验证边界。草稿只保留在当前页面，基础联测使用受控审批端口
- [查看原始验收记录](../../docs/acceptance/M99-M99.md)

### A173 会话撤销与通知 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/device-work.test.mjs)验证撤销登录、撤销交接和过期均失效。静默不提醒，同版本请求只读修订索引。
- 验证边界。只提供页面可见时的可选提醒，未接系统推送
- [查看原始验收记录](../../docs/acceptance/M99-M99.md)
