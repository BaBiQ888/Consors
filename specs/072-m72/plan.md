# M72 持久化运行 · 技术设计

## 职责与边界

本机服务持有自主工作单，网页关闭后继续执行，重启后按中断位置恢复。离线单文件和独立同步站不启动该队列。模型或外部动作可能已经发生时保留待核对状态。
[恢复规则](../../backend/src/modules/employees/application/recovery-policy.ts)核验协作记录与未决回执。[仓储](../../backend/src/modules/employees/repository.ts)实现[存储端口](../../backend/src/modules/employees/application/employee-store.ts)，事务内同步正文、会话、快照和索引。

## 入口与依赖

[start.ts](../../backend/src/start.ts) 打开 [openHarness](../../backend/src/modules/employees/runtime.ts)，启动时逐个唤醒 M68 队列。M69 的 MCP 确认和 M71 的模型回执均关联原调用。[HarnessDesk.tsx](../../frontend/modules/employees/views/HarnessDesk.tsx) 区分同一调用的执行许可和事后核账，两次确认独立。

## 数据与接口

[openEmployeeRepository](../../backend/src/modules/employees/application/recovery.ts) 独占 SQLite 文件，以客户端和公司为联合范围，每次原子替换该范围的会话与任务快照。`recordTurnUsage` 按任务内调用编号去重，分别累加已知输入和输出，缺失用量单独计次。公司预算另存账本。

实现分层见[sqlite.ts](../../backend/src/modules/employees/adapters/sqlite.ts)、[services.ts](../../backend/src/bootstrap/services.ts)。

## 关键流程与设计取舍

`recover` 在同一事务扫描各范围。纯本地中断重新排队，保留轮次和会话。协作等待与待确认工具保持原状。未取得回执的模型及已发出的 MCP 转为待核对，人工 `resolve` 核对调用编号后结束整单，不重放外部操作。

## 异常与验证

损坏快照使恢复整体回滚。[m72.test.mjs](../../tests/m72.test.mjs) 检查进程中止、重启后无需页面请求即可完成复核、重复入账拦截、失效确认和迟到结果。[harness.test.mjs](../../tests/harness.test.mjs) 验证两次确认分离、无决策和用量时工作单及账本均待核对。真实账单另验。

## 跨层回归

- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [双进程运行](../../docs/architecture/iteration.md) · [split.test.mjs](../../tests/split.test.mjs)

## 0.74.0 执行与资源约束

启动在独占事务内迁移旧会话。会话主键由空间与员工组成，编号在空间内唯一。脚本发言复合外键级联，按员工仅留最近 128 条去重依据。

[实现](../../backend/src/modules/employees/adapters/sessions.ts) · [设计与恢复](../../docs/architecture/unified-sessions.md) · [unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)

## 0.75.0 清除与恢复

清除单号迁移至 employee_removed，按空间和工作单编号精确查重，清除与快照更新在一个事务提交。释放无引用的授权配置，保留已确认偏好。

[实现](../../backend/src/modules/employees/adapters/sqlite.ts) · [设计](../../docs/architecture/session-capacity.md) · [session-capacity.test.mjs](../../tests/session-capacity.test.mjs)

## 0.76.0 观察去重记录和 SQLite 文件增长

[持续运行检查](../../scripts/session-soak.mjs)关闭写连接后检查每人最近 128 条发言的去重上限、页数和空闲页。分别记录主库、共享内存和写前日志的文件大小。采用隔离临时库，运行不修改在用公司的记录或表结构。

[检查范围与指标](../../docs/architecture/session-soak.md) · [session-soak.test.mjs](../../tests/session-soak.test.mjs)

## 0.77.0 多人并行复核

[原文引用](../../backend/src/modules/employees/adapters/review-sources.ts)仅替换多人复核子单的重复长原文字段。启动时核对根单、上级、授权名单和收发记录，异常时回滚。重启保留已收回复，调用不明时仍须人工核账。回退只使用与旧服务匹配的备份。见[恢复用例](../../tests/parallel-runtime.test.mjs)。详见 [M73 技术设计](../073-m73/plan.md)。

## 0.78.0 员工自主协商与动态任务拆解

[存储适配器](../../backend/src/modules/employees/adapters/review-sources.ts)对分项长原文和相同的带行号读取结果分别去重。[恢复校验](../../backend/src/modules/employees/application/plan-journal.ts)核对各版收发、子单和结果。外部调用不明仍需核账。回退须恢复匹配的旧备份。见[重启验证](../../tests/negotiation-runtime.test.mjs)。详见 [M74 技术设计](../074-m74/plan.md)。

## 个人经验与决策循环

[经验表](../../backend/src/modules/employees/adapters/experience.ts)复用员工会话键。恢复时验证根单引用与会话关系，已遗忘方法不能凭历史回执读回。见[存储回归](../../tests/experience-store.test.mjs)。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

保存工作单的同一事务维护可重建的分页摘要。启动先恢复再投影，旧记录缺省值不回写至执行快照。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/adapters/work-status.ts)与[复验用例](../../tests/work-status-harness.test.mjs)。

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/employee-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

## TypeScript 迁移

[领域会话接口](../../backend/src/modules/employees/domain/session.ts)由原数据库适配器实现。保留同一连接上的原子写入、会话版本和去重记录，表结构不变。见[进程内验证](../../tests/backend-types.test.mjs)和[工程验收](../../docs/acceptance/backend-typescript.md)。

公司助手通过员工后台目录区分静默、恢复、停止，按单撤权使用工具授权目录。静默后仍保留等待项，停止后核对原工作单。验收场景由在线员工自主进入等待，不写入预设工单。
