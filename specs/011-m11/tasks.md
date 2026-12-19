<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M11 主管托管 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/supervision.test.mjs](../../tests/supervision.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/mission-turns.test.mjs](../../tests/mission-turns.test.mjs)

## 逐项记录

### A28 主管托管 · 本机通过

- [x] 核对本机行为。[supervision.test.mjs](../../tests/supervision.test.mjs) 复查岗位、关系、空闲与权限。[interface.test.mjs](../../tests/interface.test.mjs) 分别变更人选和目标后均不能直接提交。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A29 主管模型与后台执行 · 本机通过

- [x] 核对本机行为。[supervision.test.mjs](../../tests/supervision.test.mjs) 拦截未授权编号、漏项和明确排除的交付项，取消后旧结果无效。界面测试核对本地零调用，预算放行后模型仅一次且无附件。
- 验证边界。真实模型遵循指令及计费
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A30 主动汇报 · 本机通过

- [x] 核对本机行为。[interface.test.mjs](../../tests/interface.test.mjs) 主管当面汇报，首页可回原任务补交或验收。[supervision.test.mjs](../../tests/supervision.test.mjs) 未参与的候选人经验保持为零。
- 验证边界。真机三维场景体验
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
