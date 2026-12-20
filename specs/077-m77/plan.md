# M77 求助补料与续办 · 技术设计

[需求](spec.md) · [验证任务](tasks.md) · [使用说明](../../docs/M77.md) · [复验记录](../../docs/acceptance/M77-M77.md)

## 职责与边界

在原求助单的员工长期会话中继续处理同一个目标。旧单是当时证据和费用的记录，保持终态。每次确认新资料都产生新根单，使用新的工作编号、工具授权、轮次和预算检查。等待期间不占决策位，不在旧调用上恢复。子项求助由负责人决定如何应对。只有根单已求助且全组已结束时才能续办。

## 入口与依赖

| 层 | 责任 |
| --- | --- |
| 工作台 | [接续操作](../../frontend/modules/employees/views/Continuation.tsx)展示核对与跳转，[派工](../../frontend/modules/employees/views/HarnessDesk.tsx)清空旧授权、保护草稿并核对回执。[客户端](../../frontend/modules/employees/hooks/harnessClient.ts)与[工作状态](../../frontend/modules/employees/views/WorkStatus.tsx)按服务记录展示 |
| 契约与准入 | 前后端复用[工作单规则](../../shared/contracts/work-order.ts)。[命令](../../backend/src/modules/employees/application/commands.ts)限定身份与空间，[准入](../../backend/src/modules/employees/domain/orders.ts)核对新权限和预算相关配置，[续办规则](../../backend/src/modules/employees/domain/continuation.ts)检查关系 |
| 决策 | [调度](../../backend/src/modules/employees/application/scheduler.ts)沿用同人串行、异人并行机制。[每轮状态](../../backend/src/modules/employees/application/loop-state.ts)和[规划器](../../backend/src/modules/employees/application/planner.ts)只投影当单证据，[单次确认](../../backend/src/modules/employees/domain/turns.ts)绑定续办来源 |
| 保存与读取 | [恢复](../../backend/src/modules/employees/application/recovery.ts)校验前后关联。[摘要投影](../../backend/src/modules/employees/adapters/work-status.ts)与[状态语义](../../backend/src/modules/employees/domain/work-status.ts)将已续办求助归入历史 |

## 数据与接口

受保护的 `POST /api/harness` 新增 `op=continue`，沿用新单字段与 `approved=true`，另需 `continuedFrom` 原根单编号。独立命令使旧服务明确拒绝，避免忽略新字段后普通派单。`submit` 不接受续办字段，客户端不能指定 `continuedBy`，员工后台续单不带入口。原入口续办仅接受与原根单一致、带版本的非周期 `origin`，见[来源规则](../081-m81/plan.md#从工作卡片处理待办)。原单原有来源保留。

同一客户端和公司内校验根单、负责人、目标、引擎及本地演练模式。新资料非空，最多 12,000 个 UTF-16 单元，比较时统一换行并去除首尾空白，存储与行号使用原输入。团队、模型接收方、偏好、工具和经验按本单重新验证。接受后仅返回 `{ accepted: true, id, continuedFrom }`。回执只确认接单，页面匹配两端编号后按修订号刷新工作详情，不在写入路径再次读取并序列化完整看板。

## 关键流程与设计取舍

1. 预览和取消都不派工。模型续单默认只选负责人，原文留空。仅在操作者选择后复制，编辑即清除确认。公司切换卸载旧界面，后台记录变化时重新检查。
2. 新编号请求先查同号指纹。重复请求内容相同只返回回执，冲突则拒绝。新单指纹包含 `continuedFrom`。原单的 `continuedBy` 由服务写入，双窗口不同编号竞争时第二份请求会发现原单已有后继。
3. 独占本机服务同步校验并在单次 SQLite 事务中写入任务树、状态摘要和版本，成功后才调度。原单仍为 `help`，有后继时投影成历史，待处理清单只跟踪新工作。旧单和新单可以独立清除。
4. 新工作首轮不携带旧观察。模型根单只额外看到 `workState.revisedSource=true`。负责人在当前工具目录内自行选择查阅、协同、求助或交稿。资料和工具返回按不可信输入处理。演练仍使用明确标注的固定规则。新单不续用旧审批或未知外部请求。

## 存储与性能

沿用 `m72_state(scope)` 工作快照。每单只增至多两个 64 字符的关联编号。保留中的引用双向对应，按追加顺序检查以排除环和分叉。清除一侧后沿用 `employee_removed(space,id)` 主键，启动时才对缺失端核对清除记录。普通读取不为每个关联查询数据库。关联校验按当前空间任务数线性执行，临时位置表随调用释放。

原有每空间 32 张根单、8 张活跃根单、每单至多 24 轮及提交时 12 MiB 快照检查继续生效。查询沿用[工作状态表及其索引](../../docs/architecture/work-status-harness.md)，无需增加表、外键、列、常驻定时器或附件。详情看板变更后仍会全量读取，原文重新授权后会独立保存。短回执不能消除快照读写成本。

## 异常与验证

- [服务与 SQLite](../../tests/continuation.test.mjs)覆盖缺料、竞争、重放、账本、清除、重启、错误关联及回滚。[工作状态存储](../../tests/work-status-harness.test.mjs)检查分页、未变和清除后状态。
- [续办界面](../../tests/continuation-desk.test.mjs)检查草稿保护、资料与权限重选、串单回执及前后跳转。[本机 HTTP](../../tests/harness.test.mjs)验证接单后回执丢失时找回新单且不重发。[工作状态界面](../../tests/work-status-desk.test.mjs)区分原单和分项。[决策循环](../../tests/work-loop.test.mjs)核对轮次与独立观察。
- 回执未知时先查看工作记录，不自动重发。升级前停服备份并同时更换前后端。回退先停止新任务、核对已调用的工具和费用，再恢复原程序及原备份。旧程序无法维护关联约束，避免混用。
