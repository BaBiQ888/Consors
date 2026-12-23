<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M97 企业应用连接器与办公能力深化 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m97.test.mjs](../../tests/m97.test.mjs)
- [tests/m37.test.mjs](../../tests/m37.test.mjs)

## 逐项记录

### A165 邮件日历目标与审批 · 部分验证

- [x] 核对本机行为。[模块测试](../../tests/m97.test.mjs)核对受控邮件与全天日程请求是否绑定预设邮箱、公司、内容和日期，界面修改预览后撤销确认。[部署复验](../../docs/acceptance/deployment-follow-up.md)无效收件人、凭据或日期均使执行确认失效，恢复配置后旧确认无法重用。
- [ ] 继续复验。真实 Microsoft 365 测试账号收发与日程仍待复验
- [查看原始验收记录](../../docs/acceptance/M97-M97.md)

### A166 回执去重和故障恢复 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/m97.test.mjs)验证重复回调只提交一次，取消、并发、重开数据库和令牌轮换后均不得重发未知投递。
- 验证边界。验证内部适配器回调，不对外开放 webhook
- [查看原始验收记录](../../docs/acceptance/M97-M97.md)

### A167 仓库、群聊与办公交付 · 部分验证

- [x] 核对本机行为。[模块测试](../../tests/m97.test.mjs)覆盖合成 GitHub、群聊传输及 Office 编解码往返，检查最少字段与公式文本处理。[隔离复验](../../docs/acceptance/local-verification.md)已在 Mac 调用 Word 和 Excel 打开样例。[本机复验](../../docs/acceptance/local-follow-up.md)原生 Office 编辑读回、字体及分页信息核对通过，修复工作簿特殊文本失真。[部署复验](../../docs/acceptance/deployment-follow-up.md)项目公开仓库匿名读取空议题列表，预览零请求、确认后一次 GET、重放被拒。
- [ ] 继续复验。授权仓库非空议题、真实群聊及其他 Office 版本仍需复验
- [查看原始验收记录](../../docs/acceptance/M97-M97.md)
