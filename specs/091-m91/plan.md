# M91 原生 PostgreSQL、连接池与故障恢复

[需求](spec.md) · [指南](../../docs/M91.md) · [证据](../../docs/acceptance/M91-M91.md)

## 职责与边界

管理连接数量、锁和可用性。继续按域单写，不自动重连或重放语义不明的操作。模型选择、同事协商和用户审批不进入存储适配器。

## 入口与依赖

[运行组](../../backend/src/bootstrap/postgres-services.ts)通过[配置](../../backend/src/infrastructure/storage/config.ts)和[连接租用](../../backend/src/infrastructure/storage/postgres.ts)组装[持锁连接](../../backend/src/infrastructure/storage/pinned-session.ts)。[工作线程协议](../../backend/src/infrastructure/storage/database.ts)与原有领域仓储兼容。[运维指南](../../docs/guides/postgres.md)说明备份和切换。

## 数据与接口

每组按存储域固定连接，办公组两条，内置站另用一条。沿用员工库版本 3、原有主外键与索引。仅按需读取当前会话和锁，不拉取业务表。健康值只有组状态与计数，参见[连接设计](../../docs/architecture/postgres-health.md)。

## 关键流程与设计取舍

先校验连接上限，再获取域锁与搜索路径。每组一个非保活时钟，显式事务和执行查询时不插入探测。空闲探测限两秒，新查询须等探测完成。失锁或连接中断停止该组、唤醒挂起请求、销毁连接，禁止回池复用。恢复前在独立库核对原唯一事件、执行记录和索引，旧进程退出并释放锁后才允许接管。

## 异常与验证

A149 用[受控驱动](../../tests/postgres-health.test.mjs)覆盖限额、探测、事务与关停。A150 用[恢复入口](../../tests/postgres-recovery.test.mjs)和[独立实例方案](../../docs/architecture/postgres-recovery.md)验证进程竞争、断流、备份和恢复。原生与离线验证分别记账。回退前停写核账，恢复与备份兼容的旧程序。

## 本机复验

恢复测试共用在途工单样例，覆盖预约入口、邀请、已批工具和事件唤醒。接管后按调用号校验恢复事件和用量。 [验证记录](../../docs/acceptance/local-follow-up.md)
