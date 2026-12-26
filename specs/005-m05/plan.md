# M5 持续运行 · 技术设计

## 职责与边界

本机服务接单后可在关页期间继续执行，记录预算、用量、失败与恢复进度。服务和电脑须保持运行。离线单页没有后台执行能力，模型估价仍需与上游账单核对。

## 入口与依赖

[duty.ts](../../frontend/modules/platform/application/duty.ts) 的 `DutyClient` 协调提交和回收，[Briefing.tsx](../../frontend/modules/platform/views/Briefing.tsx) 展示待办。M2 私聊、M3 发言与交付、M4 返工共享 [execution.ts](../../shared/application/execution.ts) 的 `execute`。

## 数据与接口

[来源规则](../../shared/contracts/work-status.ts)把带版本的目标项目映射到项目编号，普通团队保留根单额度。[模型调用](../../backend/src/modules/employees/adapters/models.ts)按根单归集协作费用。补料、返工由服务继承目标项目预算编号，恢复时核对来源，不继承原单写回权限。历史费用不迁移。见[项目预算复验](../../docs/acceptance/goal-projects.md)。

[回执对账](../../shared/application/duty.ts) 核对命令与尝试标识，再交给[结果合并](../../shared/application/dispatch.ts)。浏览器只负责凭据、提交、查询和通知。

[backend/src/modules/workforce/application/duty.ts](../../backend/src/modules/workforce/application/duty.ts) 的 `openDuty` 使用 SQLite 保存任务、回执和检查点。`Ticket` 描述授权输入，`Checkpoint` 保留设计前已完成的正文。公司端保存待收编号和待确认列表，`reconcile` 核对目标与尝试编号后合并结果。

实现分层见[validation.ts](../../backend/src/modules/workforce/application/validation.ts)、[budget.ts](../../backend/src/modules/workforce/domain/budget.ts)、[ledger.ts](../../backend/src/modules/workforce/persistence/ledger.ts)、[employees.ts](../../frontend/infrastructure/transport/employees.ts)。

## 关键流程与设计取舍

接单时同时检查公司和项目额度。模型调用预留次数和估算费用，超限时等待手动继续。正文落盘后只需恢复封面。页面将回执与业务结果一起保存，再确认接收，以免重连重复交付。

「预算与用量」和[工作状态](../076-m76/plan.md)共用[费用标签规则](../../frontend/modules/platform/application/duty.ts)。仅对已登记调用且结果未知的回执区分是否有实际金额，零元有效，估算不算核账。仅参与本地排版的设计师、工作简报和历史回执保留原状态。展示不改变回执、费用汇总或重发限制。

## 异常与验证

模型已发出而结果不明时禁止自动重发。第一单若要求真实案例，秘书会排除“无真实案例”“案例来源尚未提供”等否定表述并请求补充。[duty.test.mjs](../../tests/duty.test.mjs) 使用本机回环和临时数据库测试断开、重启与预算。[interface.test.mjs](../../tests/interface.test.mjs) 复测首单交付及缺案例分支。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [双进程运行](../../docs/architecture/iteration.md) · [split.test.mjs](../../tests/split.test.mjs)

## 0.74.0 执行与资源约束

预算按公司和项目的复合键查询。队列跳过已占用员工，普通阶段上限 4 个。首屏和版本缺口加载完整账本，其余同步可按版本返回变更。

[实现](../../backend/src/modules/workforce/persistence/ledger.ts) · [设计与恢复](../../docs/architecture/ledger-performance.md) · [ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)

## 0.75.0 首单与后台交接

在独立公司中用本地 Pi 返工，编辑沿用会话，设计师独立执行。正文与封面均批准 V2。资料缺少真实案例时请求补交。普通值班领取时跳过跨入口占用者，等待释放后重新调度。

[实现](../../backend/src/modules/workforce/application/dispatch.ts) · [设计](../../docs/architecture/duty-concurrency.md) · [duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs) · [实测样本](../../docs/acceptance/session-075.md)

## 0.76.0 历史回执

「秘书简报」中的[历史回执](../../frontend/modules/platform/views/Briefing.tsx)通过[分页用例](../../frontend/modules/platform/application/briefing.ts)和[传输层](../../frontend/infrastructure/transport/dutyHistory.ts)按需读取摘要。关闭或切换公司时取消旧请求，最多保留一页和 64 个先前位置。现有预算合计仍包含筛选范围内的全部回执。

[服务端](../../backend/src/modules/workforce/application/history.ts)按客户端与公司限定游标。[持久层](../../backend/src/modules/workforce/persistence/ledger.ts)按入队倒序用范围索引翻页，额外读一条判断是否还有下一页。重启后刷新首页。原有整账和确认协议不变，库表无需迁移。

[前端设计](../../docs/architecture/ledger-history-ui.md) · [接口设计](../../docs/architecture/ledger-history.md) · [ledger-history-ui.test.mjs](../../tests/ledger-history-ui.test.mjs) · [ledger-history.test.mjs](../../tests/ledger-history.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/duty-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。
