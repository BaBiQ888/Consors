<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M113 后台工作与 Mac 交付 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/desktop-activity.test.mjs](../../tests/desktop-activity.test.mjs)
- [tests/desktop.test.mjs](../../tests/desktop.test.mjs)
- [tests/desktop-mac.test.mjs](../../tests/desktop-mac.test.mjs)
- [tests/desktop-workspace.test.mjs](../../tests/desktop-workspace.test.mjs)
- [tests/work-status-desk.test.mjs](../../tests/work-status-desk.test.mjs)
- [tests/m62.test.mjs](../../tests/m62.test.mjs)
- [tests/release-inputs.test.mjs](../../tests/release-inputs.test.mjs)

## 逐项记录

### A203 关窗与退出 · 部分验证

- [x] 核对本机行为。[图形自检](../../tests/desktop-mac.test.mjs)关窗后经菜单回到原单，退出后独立 Web 仍可用。[受控模型](../../tests/desktop.test.mjs)只计量一次
- [ ] 继续复验。待复验长时间隐藏、真实休眠、意外退出和未知外部动作
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A204 提醒与文件 · 部分验证

- [x] 核对本机行为。[变化与跳转](../../tests/desktop-activity.test.mjs)核对三页、失效与去重。[应用自检](../../desktop/web/verify.ts)实测菜单、授权草稿和 Markdown 回读
- [ ] 继续复验。真实系统通知的授权、拒绝和点击，Finder 拖放及保存面板的取消、覆盖仍待实测
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)

### A205 Mac 安装 · 部分验证

- [x] 核对本机行为。[本地安装镜像](../../scripts/build-desktop.mjs)与[两版服务原单回读](../../tests/desktop-workspace.test.mjs)在 Apple Silicon 上复验
- [ ] 继续复验。本机临时签名。待依赖再分发复核、Developer ID、时间戳、公证、Intel 与干净设备安装验收
- [查看原始验收记录](../../docs/acceptance/M111-M114.md)
