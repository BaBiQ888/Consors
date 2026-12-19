<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M7 目标派工与员工成长 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/mission.test.mjs](../../tests/mission.test.mjs)
- [tests/interface.test.mjs](../../tests/interface.test.mjs)
- [tests/shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [tests/mission-turns.test.mjs](../../tests/mission-turns.test.mjs)
- [tests/pi-boundary.test.mjs](../../tests/pi-boundary.test.mjs)

## 逐项记录

### A16 目标派工 · 本机通过

- [x] 核对本机行为。[mission.test.mjs](../../tests/mission.test.mjs) 跳过忙碌员工，可由两人兼任。[interface.test.mjs](../../tests/interface.test.mjs) 修改任务、人选或资料后要求重新授权。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A17 团队简报 · 本机通过

- [x] 核对本机行为。[mission.test.mjs](../../tests/mission.test.mjs) 四项分工仅获得相应摘录，署名和行号进入简报。缺项保留原任务，补资料后迟到回执无效。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)

### A18 员工成长与个人经验 · 本机通过

- [x] 核对本机行为。[mission.test.mjs](../../tests/mission.test.mjs) 演示和未验收工作不计经验，已确认方法可用于后续任务，替换或撤销不改历史回执。
- [查看原始验收记录](../../docs/acceptance/M01-M11.md)
