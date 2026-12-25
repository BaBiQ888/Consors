<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M102 员工与部门管理工具 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/company-staff.test.mjs](../../tests/company-staff.test.mjs)

## 逐项记录

### A179 组织创建 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-staff.test.mjs)验证自定义岗位、空位复用、重名、上级关系和异常时保留原公司。
- 验证边界。未实机验证极限空间布局
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)

### A180 人事变更 · 本机通过

- [x] 核对本机行为。[用例](../../tests/company-staff.test.mjs)验证复制隔离、调岗、待办阻断、交接、复职与正式离职后恢复存档。
- 验证边界。仅本机合成数据
- [查看原始验收记录](../../docs/acceptance/M101-M110.md)
