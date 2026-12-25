<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M103 统一能力目录与配置 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-capabilities.test.mjs](../../tests/company-capabilities.test.mjs)

## 逐项记录

### A181 能力发现 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-capabilities.test.mjs)验证核对技能、内置项和 MCP 目录，无技能正文或密钥泄漏，拒绝不存在的能力。
- 验证边界。已安装记录测试，未访问外部服务
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A182 配置核对 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-capabilities.test.mjs)验证核对模型、工作说明、独立聊天、接单和写稿，安装受限，拒绝未知模型及缺少的依赖。
- 验证边界。未测试真实供应商模型切换
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
