<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M101 公司助手与自然语言管理 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-assistant.test.mjs](../../tests/company-assistant.test.mjs)
- [tests/goal-receipts.test.mjs](../../tests/goal-receipts.test.mjs)
- [tests/online-guards.test.mjs](../../tests/online-guards.test.mjs)

## 逐项记录

### A177 空公司入口 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-assistant.test.mjs)验证在构建页面从空公司发起一条需求，建组、招聘、授权后确认派工，跟进关闭，核对七笔助手调用及员工工具隔离。
- 验证边界。模拟浏览器、受控模型与内存 SQLite，未连接真实供应商
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A178 自主决策 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-assistant.test.mjs)验证同一目标按名单变化选择招聘或结束，覆盖补齐依赖后重试、撤销、过期、无效参数与重复提交。
- 验证边界。使用取消与超时信号，未等待真实长超时
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
