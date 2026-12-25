<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M104 持续授权、批量开关与撤权 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-grants.test.mjs](../../tests/company-grants.test.mjs)

## 逐项记录

### A183 批量开关 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-grants.test.mjs)验证按部门和岗位操作，验证重复、跨人隔离、导入、周期、停用复职及插件依赖与关闭时撤权。
- 验证边界。批量按执行时名单，不追踪未来入职
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A184 在线撤权 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-grants.test.mjs)验证后台指纹核对旧单，新增授权不追溯，撤权中止旧单，模拟失联、写盘失败和插件补偿。
- 验证边界。同步失败保留已保存事项，不能保证离线立即撤权
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
