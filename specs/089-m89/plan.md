# M89 员工自主协商、异议处理与动态组织协作

[需求](spec.md) · [用户操作](../../docs/M89.md) · [验收](../../docs/acceptance/M89-M89.md)

## 职责与边界

负责人按本单证据决定独立工作、发现能力、发邀请或求助。平台验证员工身份、当前授权、分项版本和预算，不替负责人投票。沿用同一员工的长期会话和既有调度，不新建讨论会话。拒绝、另案、超时和接单后的有据异议分别处理。

## 入口与依赖

- [同事发现](../../backend/src/modules/employees/application/team-discovery.ts)、[协作目录](../../backend/src/modules/employees/application/messages.ts)、[邀请](../../backend/src/modules/employees/application/invitations.ts)与[异议处理](../../backend/src/modules/employees/application/dissent.ts)复用团队授权和现有调用边界。
- [模型输入](../../backend/src/modules/employees/application/plan-turn.ts)与[观察状态](../../backend/src/modules/employees/application/loop-state.ts)仅选取当前分项。[调度器](../../backend/src/modules/employees/application/scheduler.ts)提交[回信](../../backend/src/modules/employees/application/message-links.ts)和费用，按[事件类型](../../backend/src/modules/employees/domain/types.ts)及[日志校验](../../backend/src/modules/employees/application/invitation-journal.ts)恢复。
- [员工后台](../../frontend/modules/employees/views/HarnessDesk.tsx)经[回执](../../frontend/modules/employees/hooks/harnessClient.ts)和[邀请归并](../../frontend/modules/employees/hooks/invitations.ts)显示[分项依据](../../frontend/modules/employees/views/InvitationProgress.tsx)。[来源摘要](../../backend/src/modules/employees/application/entry.ts)经[校验](../../frontend/modules/employees/hooks/entryClient.ts)显示在[原入口](../../frontend/modules/employees/views/EntryWork.tsx)。

## 数据与接口

详见[协议](../../docs/architecture/dissent.md)。同一根单的邀请调用、版本、分项和员工确定一次异议。异议、依据及取舍理由各限一行 400 码元。[状态归并](../../backend/src/modules/employees/domain/dissent-status.ts)只引用已转交事件。[状态索引](../../backend/src/modules/employees/adapters/work-status.ts)和[用户提示](../../backend/src/modules/employees/domain/work-status.ts)将已回报的异议列为历史。来源卡可附 dissent 四项计数，不回传协商原文。无异议时省略。沿用员工快照事务和已有索引，无新表、文件、计时器或轮询。每单至多 24 轮，来源每页至多 8 个根单。

## 关键流程与设计取舍

接受前只可回应或求助。接受后员工可用 raise_objection 返回证据，分项保留 help，收齐回信后发起人可用 resolve_objection 说明采纳、保留原判断或决定改派。改派须真正调整同名分项并取得新回复。未处置的下级分项不能通过再次向上质疑跳过。最多三版、四个分项，阻止向祖先循环邀请。等待时释放执行位，超时沿用原计时器。见[观察与界面](../../docs/architecture/dissent-view.md)。

## 异常与验证

拒绝过期、重复、越权和错配处置。重启后不重发结果不明的调用。旧程序无法识别新事件，按[配套备份步骤](../../docs/M90.md)回退。

- A143 [能力发现](../../tests/invitation-discovery.test.mjs)、[响应时限](../../tests/invitation-deadlines.test.mjs)、[运行时](../../tests/dissent-runtime.test.mjs)验证选择与退出。
- A144 [异议协议](../../tests/dissent-protocol.test.mjs)、[模型观察](../../tests/dissent-planner.test.mjs)覆盖嵌套和跨版本隔离。
- A145 [员工界面](../../tests/dissent-desk.test.mjs)、[来源响应](../../tests/entry-client.test.mjs)、[索引](../../tests/entry-index.test.mjs)和[跨模块联调](../../docs/architecture/dissent-runtime.md)核对状态与计量。受控结果不能证明真实供应商判断质量。
