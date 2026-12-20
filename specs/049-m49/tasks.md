<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M49 动态浏览器 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m49.test.mjs](../../tests/m49.test.mjs)
- [tests/window.test.mjs](../../tests/window.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/storage-performance.test.mjs](../../tests/storage-performance.test.mjs)
- [tests/chromium.test.mjs](../../tests/chromium.test.mjs)

## 逐项记录

### A68 操作动态页面 · 本机通过

- [x] 核对本机行为。[m49.test.mjs](../../tests/m49.test.mjs) 验证演练表单、刷新保留登录、CSV 上传下载与 30 行转交。[window.test.mjs](../../tests/window.test.mjs) 模拟专用窗口和整页离开，清除会话与预览后重新打开。[隔离复验](../../docs/acceptance/local-verification.md)用真实 Chrome 核对动态脚本、登录隔离、上传下载与专用可见窗口的单次读取。受控异常验证关闭失败提示。
- 验证边界。合成页面，不含外部业务站点或真实登录
- [查看原始验收记录](../../docs/acceptance/M48-M59.md)
