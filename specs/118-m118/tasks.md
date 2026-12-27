<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M118 指令进结果出的弹窗 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/autonomy.test.mjs](../../tests/autonomy.test.mjs)
- [tests/company-assistant.test.mjs](../../tests/company-assistant.test.mjs)

## 逐项记录

### A218 自动办理边界 · 部分验证

- [x] 核对本机行为。[确认规则](../../tests/autonomy.test.mjs)和[助手授权范围](../../tests/company-assistant.test.mjs)验证直接办理、各类确认原因、服务商同意的记住与撤回，以及副本不带同意
- [ ] 继续复验。仅受控模型响应与合成账本，未调用付费模型；授权页、头顶小窗等其余入口在后续批次接入
- [查看原始验收记录](../../docs/acceptance/M118-M118.md)

### A219 一句话交代工作 · 部分验证

- [x] 核对本机行为。[一键派工](../../tests/entry-private.test.mjs)验证首次服务商、额度与单价确认卡、当场增额和记住，以及之后额度内直接派工、清空草稿
- [ ] 继续复验。聊天里的草稿仍先转入交代工作再一键派出；未在完整应用中截图
- [查看原始验收记录](../../docs/acceptance/M118-M118.md)

### A220 授权页自动提交 · 部分验证

- [x] 核对本机行为。[授权表单](../../tests/entry-consent.test.mjs)及会议、项目、团队、私聊、返工与周期计划各入口用例验证一键派工、确认卡原因、改动后撤卡、页面令牌变化拒绝和资料默认附带可取消
- [ ] 继续复验。目标仍由来源表单填写并带入；未在完整应用中截图
- [查看原始验收记录](../../docs/acceptance/M118-M118.md)

### A221 助手补齐工具 · 部分验证

- [x] 核对本机行为。[业务单测](../../tests/business-management.test.mjs)、[办公室工具](../../tests/business-organization.test.mjs)、[助手改名](../../tests/company-assistant.test.mjs)和[对话回放](../../tests/goals-management.test.mjs)验证会议室、员工档案、外观、家具、公司改名和实际账单
- [ ] 继续复验。员工私聊、首发文章立项和固定分工派工尚未做成工具；未调用付费模型
- [查看原始验收记录](../../docs/acceptance/M118-M118.md)

### A222 结果卡与安全卡 · 部分验证

- [x] 核对本机行为。各入口[原单验收](../../tests/entry-private.test.mjs)与[团队验收](../../tests/entry-team.test.mjs)验证一键验收、停止需再确认，[助手](../../tests/company-assistant.test.mjs)凭据单独成卡
- [ ] 继续复验。只去掉了工作单验收的勾选框，项目审阅与交付审阅两套验收尚未合并；私聊撰写、主管托管、目标派工、首发文章立项、项目返工和会议室立项的来源表单尚未改成指令条
- [查看原始验收记录](../../docs/acceptance/M118-M118.md)
