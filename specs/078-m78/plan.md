# M78 自主工作单验收与返工 · 技术设计

[需求](spec.md) · [验证任务](tasks.md) · [使用说明](../../docs/M78.md) · [复验记录](../../docs/acceptance/M78-M78.md)

## 职责与边界

员工交稿结束执行，委托人核对交付后另行决定验收或退回。每份交稿最多作出一个决定。验收只保存决定。返工保留原单和证据，创建有独立编号、资料、团队、工具、轮次与用量的新根单。原负责人沿用同一长期会话。仅处理自主工作根单，项目文件版本、协作分项、求助和未决调用继续使用各自的处理入口。

## 入口与依赖

| 层 | 责任 |
| --- | --- |
| 工作台 | [操作面板](../../frontend/modules/employees/views/DeliveryReview.tsx)按交付版本绑定确认，[派工](../../frontend/modules/employees/views/HarnessDesk.tsx)保护草稿、重置授权，[客户端](../../frontend/modules/employees/hooks/harnessClient.ts)核对短回执。[工作状态](../../frontend/modules/employees/views/WorkStatus.tsx)显示服务结论。见[界面设计](../../docs/architecture/delivery-review-desk.md) |
| 命令与领域 | [工作单规则](../../shared/contracts/work-order.ts)供两端使用。[命令](../../backend/src/modules/employees/application/commands.ts)限定客户端与公司，[准入](../../backend/src/modules/employees/domain/orders.ts)检查新授权，[交付领域](../../backend/src/modules/employees/domain/delivery-review.ts)核对交付与前后单关系，复用[续办](../../backend/src/modules/employees/domain/continuation.ts)的同一工作判断 |
| 决策 | [运行时](../../backend/src/modules/employees/runtime.ts)按[目录](../../backend/src/modules/employees/application/tool-directory.ts)组装[旧稿工具](../../backend/src/modules/employees/application/rework-tools.ts)。[调度](../../backend/src/modules/employees/application/scheduler.ts)、[调用授权](../../backend/src/modules/employees/domain/turns.ts)、[轮次](../../backend/src/modules/employees/application/loop-state.ts)和[模型输入](../../backend/src/modules/employees/application/planner.ts)控制可见观察。见[工具契约](../../docs/architecture/rework-tools.md) |
| 存储与读取 | [恢复](../../backend/src/modules/employees/application/recovery.ts)检查关联，[工作看板](../../backend/src/modules/employees/adapters/board.ts)生成确认版本。[状态摘要](../../backend/src/modules/employees/adapters/work-status.ts)与[状态语义](../../backend/src/modules/employees/domain/work-status.ts)区分执行结束及用户决定。见[查询设计](../../docs/architecture/work-status-harness.md) |

## 数据与接口

沿用受保护的 `POST /api/harness`。命令带 `client`、`company`、`op`、`id` 与 `approved=true`。看板为已交稿且有正文的根单投影 `deliveryVersion`，按空间、编号、创建时间、派工指纹、负责人、目标与交稿正文生成。版本用于核对用户看到的稿件，不授予访问权。无关单变更或记录验收决定不会改变该版本。

| 命令 | 输入与返回 |
| --- | --- |
| `acceptDelivery` | 仅接受上述公共字段与 `deliveryVersion`，`id` 为原单。返回 `{accepted:true,id,deliveryVersion}`。不启动调度器，不消耗模型轮次 |
| `rework` | `id` 为新编号。按派工规则提交当前授权，另带 `reworkOf`、`deliveryVersion`、`feedback`，仅模型可选 `includeDraft:true`。返回 `{accepted:true,id,reworkOf}` 表示已接单。禁带旧入口 `origin`、`continuedFrom`、决定、快照和内部校验值 |

反馈 1 至 800 个 UTF-16 单元，拒绝空白、无效控制字符、双向覆盖和不完整的代理项。资料最多 12,000 个单元。模型可不填资料，本地演练须更正完整资料，换行标准化和首尾去空白后仍相同会拒绝。沿用负责人、目标、引擎和演练模式。其余字段按新单重新验证。

## 关键流程与设计取舍

1. 两端核对根单 `phase=done`、非空正文、全组终态且无待核对回执。服务在提交时重读当前空间。验收在原单写 `review={decision:'accepted',at}`。退回写 `review={decision:'returned',at,successor}` 并追加带 `reworkOf` 和反馈的新单。原单的执行阶段、结果、历史、轮次、费用保持不变。
2. 本机服务独占数据库，同步准入和提交。同版本重复验收复用回执。新派单指纹包括返工来源、交付版本、原始反馈和读稿授权。先核对同编号重放，再检查前单，允许原单被清除后找回同一份接单回执。冲突、同稿第二个决定和已清除编号均拒绝。快照、清除标记、摘要与修订号在同一事务中提交，成功后才调度。
3. 未授权不复制旧稿。显式授权时仅从服务原单复制交稿为私有 `priorDraft`。旧稿和 `reworkSeal` 不进入看板、工作摘要或普通模型输入。调用授权绑定来源、反馈、授权标记与稿件。模型通过用户消息取得本单反馈，按需查证、协作、求助或交稿。仅负责人成功调用 `read_previous_draft({})` 后才投影授权旧稿，日志只存短回执。分项不会自动收到旧稿或反馈。外部工具仍需当前许可和独立审批。
4. 同人串行、异人并行。每轮依新观察决策，工具成功后从目录移除，保持既有轮次、预算、重复失败与中断核账限制。旧稿和反馈不能替代授权，提示不能保证模型不复述已读内容。返工若求助可按 [M77](../077-m77/plan.md) 补料续办，不自动传递反馈或读稿许可。新稿可独立验收或再退回。

## 存储与性能

保留 `m72_state(scope)`、`employee_removed(space,id)` 和 `employee_work_status(space,id)` 主键。前后引用允许独立清除，采用快照内按追加顺序、双向对应、唯一后继校验。启动时检查缺失端的清除记录，并用 `reworkSeal` 核对本单快照一致性。校验值用于发现数据损坏，无法抵御可改写数据库及校验值的攻击者。按任务量线性构建位置表和待核对根单集合，不逐个关联读取快照。

工作状态表增可空 `delivery`、`rework` 两列，从原始快照恢复，按行差量写入。按原空间与员工索引游标分页，仅对根单显示决定，摘要时间取执行更新和决定时间较晚者。两个标记不参与过滤，无需额外索引或外键。详情仍会在工作版本变化后读取整份看板，命令只返回操作回执。

每空间最多 32 张根单、8 张活跃根单，单组至多 24 轮。保留提交时 12 MiB 空间检查。获准的旧稿副本每单至多 30,000 个 UTF-16 单元，清除原单后仍在返工单内。模型观察历史共用 32,000 个序列化单元，超长时显式标出截断。未增单独文件、常驻缓存或轮询。快照读写、已授权副本和连续多轮模型输入仍有成本。

## 异常与验证

- [交付事务](../../tests/delivery-review.test.mjs)、[旧稿工具](../../tests/rework-tools.test.mjs)、[界面](../../tests/delivery-review-desk.test.mjs)与[本机 HTTP](../../tests/harness.test.mjs)覆盖版本竞争、损坏快照、先清原单、重启后恢复、受控决策与求助续办。回执未知先查看当前记录，不自动重发。
- [工作摘要](../../tests/work-status-harness.test.mjs)、[状态界面](../../tests/work-status-desk.test.mjs)、[续办](../../tests/continuation.test.mjs)、[决策循环](../../tests/work-loop.test.mjs)和[统一会话](../../tests/unified-sessions.test.mjs)分别核对旧表升级、权限、历史分页、核账与员工并行。真实模型、长期资源占用与实机表现另行验证。
- 升级前停服备份数据库与浏览器存档，前后端同步切换。回退时停止新派工，核对在途操作与账目，保留升级期间的证据，再恢复旧程序和配套备份。旧程序无法维护新决定，避免混用。

[原入口返工](../081-m81/plan.md#从工作卡片处理待办)复用相同的交付版本和旧稿授权检查。带来源的后续单在接单与恢复时核对原根单的入口、议题和版本。
