# M29 后台团队 · 技术设计

## 职责与边界

本机服务接单后独立完成分工、起草和复核。关闭网页不停止已受理的协作。服务可用性、员工权限和额度仍限制执行，离线单页没有后台队列。

## 入口与依赖

M13 [团队协作](../../frontend/modules/collaboration/views/TeamworkPanel.tsx) 提交订单，M35 调度复用同一接单通道。M27 流程版本附在订单上。[duty.ts](../../frontend/modules/platform/application/duty.ts) 的 reconcile 接收交付，工作区保存后再确认。

## 数据与接口

[共享值班协议](../../shared/application/duty.ts) 定义命令与回执。浏览器提交命令，服务端核对持久化状态。

[backgroundTeams.ts](../../shared/domain/platform/backgroundTeams.ts) 通过 teamTicket 生成 TeamTicket，深复制本次材料、名单、成员配置和流程版本，避免提交前原草稿改动波及已确认内容。prepareTeam 只还原本单所需的执行环境，runTeam 调用 collaborate。[teams.ts](../../backend/src/modules/workforce/application/teams.ts) 的 openTeams 以工作区和编号为主键，将进度、请求检查点和待领取结果写入 SQLite。

## 关键流程与设计取舍

无依赖且人员独立的分工并行。请求前先记预算和调用状态，成功回复与检查点一起提交。重启按步骤名和输入摘要复用已确认回复。终态清除授权、原始材料与中间结果，保留交付直至确认，重复提交不重复开单。

## 异常与验证

预算不足可待额度恢复，未确认请求转入中断状态，复核后才能继续。模型配置变化使旧授权失效。[m29.test.mjs](../../tests/m29.test.mjs) 覆盖关页领取、并发预算、定向返工、中断恢复和停止后的迟到回复。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.74.0 执行与资源约束

规划、撰写、复核各自按真实执行人进入员工队列。缓存复用不多记轮次，运行中最多持有四组团队，预算暂停后释放内存对象。

[实现](../../backend/src/modules/workforce/application/teams.ts) · [设计与恢复](../../docs/architecture/duty-concurrency.md) · [duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)

## 0.76.0 保留团队回执的位置

[团队执行](../../backend/src/modules/workforce/application/teams.ts)按已有复合主键执行冲突更新，避免记录因状态切换跳过尚未读取的历史页。沿用原有事务与预算触发器，核对预留、实际调用和补账各自只记一次。本次无表结构变更，旧版写入可能重新排序。

[分页与计量](../../docs/architecture/ledger-history.md) · [ledger-history.test.mjs](../../tests/ledger-history.test.mjs)

## 与 M76 工作状态的关系

团队步骤以单次执行回执显示，团队计划仍由原模块管理。查询状态不代收结果。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/workforce/persistence/work-status.ts)与[复验用例](../../tests/work-status-duty.test.mjs)。

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/duty-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。
