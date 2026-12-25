<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M44 代码运行 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m44.test.mjs](../../tests/m44.test.mjs)
- [tests/automation.test.mjs](../../tests/automation.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [tests/transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [tests/goal-receipts.test.mjs](../../tests/goal-receipts.test.mjs)

## 逐项记录

### A63 核对数字与运行程序 · 本机通过

- [x] 核对本机行为。[automation.test.mjs](../../tests/automation.test.mjs) 仅传整数 24 与 8，本机 Python 和 Node.js 均得 32。[m44.test.mjs](../../tests/m44.test.mjs) 用受控 Docker 接口验证镜像、依赖、输入及单次凭证，软链启动自检遇到无效镜像会退出 1。[隔离复验](../../docs/acceptance/local-verification.md)在禁网、只读的 Python 和 Node.js 容器核对中位数 120 和文件总计 420。
- 验证边界。仅内置离线依赖，未测第三方包
- [查看原始验收记录](../../docs/acceptance/M36-M47.md)
