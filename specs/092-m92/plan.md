# M92 异步任务队列、调度公平性与并发治理

[需求](spec.md) · [设置](../../docs/M92.md) · [证据](../../docs/acceptance/M92-M92.md)

## 职责与边界

按客户端、公司和员工共享一条决策通道。不同员工可并发，调度顺序不改变角色、工具和分工。队列只持有等待资格，账本和授权仍由对应工单管理。

## 入口与依赖

[办公装配](../../backend/src/bootstrap/wiring.ts)给[会话服务](../../backend/src/modules/employees/application/sessions.ts)和[执行内核](../../backend/src/modules/runtime/kernel.ts)注入同一配置。[就绪队列](../../backend/src/modules/employees/application/session-queue.ts)管理公司轮转、员工顺序与等待时间。[自主单调度器](../../backend/src/modules/employees/application/scheduler.ts)重读已提交的工作，不恢复旧闭包。

## 数据与接口

[五项配置](../../backend/src/bootstrap/diagnostics.ts)约束活动、全局等待、每空间等待、每人等待和时间。默认 8、256、128、32、120000 毫秒。原统计接口不变，额外诊断只返回计数。等待项按插入顺序过期，不复制工作快照。沿用原工作存储、主外键和索引，无新表或文件。

## 关键流程与设计取舍

[队列](../../docs/architecture/session-fairness.md)使用单调时间和一个最近截止计时器。每次取出前再次处理过期项，同人按序，跨公司轮转。过期或取消时删除监听和索引。只允许未执行的[排队租约](../../docs/architecture/scheduler-leases.md)重新申请。自主工单按空间合并退避，每次领取前检查所有者、根单、唤醒版本和当前授权。已执行者持有位置至结束。此机制不提供跨主机分布式锁。

## 异常与验证

- A151 [公平性](../../tests/session-fairness.test.mjs)、[值班并发](../../tests/duty-concurrency.test.mjs)和[统一会话](../../tests/unified-sessions.test.mjs)验证积压与跨入口互斥。
- A152 [租约](../../tests/scheduler-leases.test.mjs)、[唤醒](../../tests/wake-integrity.test.mjs)和[运行边界](../../tests/runtime-harness.test.mjs)核对退避、权限变更及未知回执。回退前停服核账，移除自定义队列配置并恢复配套版本。
