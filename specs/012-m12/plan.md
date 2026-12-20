# M12 自主经营 · 技术设计

## 职责与边界

周期计划让员工按本机日历交付摘录，CEO 可试跑、暂停或撤销。固定资料按授权时的快照读取，动态日报只取本人最近 24 小时的普通值班状态。关页执行依赖本机值班服务。

## 入口与依赖

从 0.98.0 起，「工作台」默认展示工作概览。通过[功能目录](../../frontend/app/workbench/ModuleMenu.tsx)选择「自主经营」或搜索 M12 后才挂载周期计划。概览为界面导航状态，不新建里程碑，不改变计划身份或启停行为。窄屏通过顶部菜单进入。见[回归记录](../../docs/acceptance/office-interactions.md)。

[OperationsPanel.tsx](../../frontend/modules/employees/views/OperationsPanel.tsx) 经 M5 [duty.ts](../../frontend/modules/platform/application/duty.ts) 收发计划命令与回执。M35 的异常巡检复用调度器。晨报和日报可转给 M18 编辑。

## 数据与接口

[值班协议](../../shared/application/duty.ts) 描述计划命令与回执，界面通过本机服务提交请求。关页后由服务保留已授权的排期。

[operations.ts](../../shared/domain/employees/operations.ts) 定义 ScheduleCommand、Schedule 和 Cycle。[schedule.ts](../../backend/src/modules/workforce/application/schedule.ts) 的 openSchedule 以空间和计划编号为主键，分开保存计划、原文和下次时间。浏览器仅收计划摘要。

## 关键流程与设计取舍

calendar 计算下一时刻。自动任务以计划和时间槽去重，手动任务以计划和试跑编号去重，两者可同时到达。tick 在一次 SQLite 事务中入队并推进日期，停机后只补最近一次。receiveCycle 按目标编号回填，daily 汇总工作。

## 异常与验证

暂停清空下次时间并取消未结束任务。撤销还清除原文，保留编号以拦截重发。[m12.test.mjs](../../tests/m12.test.mjs) 覆盖重启、试跑、回执重放及跨公司隔离。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.74.0 执行与资源约束

周期任务和临时派单共用值班队列。运行使用原有员工编号和模型预算，暂停后的迟到结果不得写入下一轮。

[实现](../../backend/src/modules/workforce/application/dispatch.ts) · [设计与恢复](../../docs/architecture/duty-concurrency.md) · [duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/duty-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。
