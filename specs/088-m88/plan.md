# M88 全入口自主执行与统一决策循环深化

[需求](spec.md) · [操作与回退](../../docs/M88.md) · [验收证据](../../docs/acceptance/M88-M88.md)

## 职责与边界

让用户在工作发生处确认目标、材料和授权，并在负责人主动等待时补回证据。使用同一客户端、公司和员工对应的长期会话，每单独立保留目标、工具授权、材料、版本和用量。平台掌握身份、预算、调度和回执。模型按最新观察决定行动。选择执行方式、展开表单或查看问题均不发起模型调用。

既有单次操作、固定流程和本机演练保留独立授权。兼容请求不自动升级，审批、同事分项、未知外部回执、人工核账和已结束求助的续办仍由员工后台处理。SDK v1 继续限定应用身份及单名员工，不扩大其读写范围。

## 入口与依赖

- [服务能力](../../backend/src/http/page.ts)经[页面会话](../../shared/contracts/session.ts)和[传输层](../../frontend/infrastructure/transport/http.ts)进入[执行方式选择](../../frontend/modules/employees/views/EntryMode.tsx)。[个人工作](../../frontend/modules/employees/views/Delivery.tsx)、[团队](../../frontend/modules/collaboration/views/TeamworkPanel.tsx)、[群聊](../../frontend/modules/collaboration/views/Meeting.tsx)、[会议](../../frontend/modules/collaboration/views/MeetingsPanel.tsx)和[返工](../../frontend/modules/projects/views/RevisionForm.tsx)保留各自的业务输入和采用条件。
- [目标派工](../../frontend/modules/employees/views/Mission.tsx)和[主管托管](../../frontend/modules/employees/views/SupervisorPanel.tsx)经[参与范围](../../frontend/modules/employees/application/goalScope.ts)、[归档入口](../../frontend/modules/employees/views/EntryArchive.tsx)接入[本单授权](../../frontend/modules/employees/views/EntryConsent.tsx)。[周期计划](../../frontend/modules/employees/views/AutonomousSchedules.tsx)仍由[定时服务](../../backend/src/modules/workforce/application/recurring.ts)创建工作。
- [工作卡](../../frontend/modules/employees/views/EntryWork.tsx)按需展示[补证视图](../../frontend/modules/employees/views/EntryFeedback.tsx)。[回执校验](../../frontend/modules/employees/hooks/entryFeedback.ts)通过[运行时契约](../../shared/contracts/agent-runtime.ts)调用[员工命令](../../backend/src/modules/employees/application/commands.ts)。[原入口补证](../../backend/src/modules/employees/application/entry-feedback.ts)和[应用命令](../../backend/src/modules/employees/application/open-work.ts)共用[等待队列](../../backend/src/modules/employees/application/wake-queue.ts)的资格检查和收件规则。

## 数据与接口

本机服务声明 `entryWork: 1` 和 `entryFeedback: 1`，旧页面可忽略新增能力。来源按[类型定义](../../shared/contracts/handoff.ts)和[来源校验](../../shared/contracts/work-status.ts)扩展 `mission`、`delegate`。[接单规则](../../backend/src/modules/employees/domain/orders.ts)要求这两类来源有版本且来源编号与负责人一致，主管还须有 `plan_team`。页面按组织和岗位过滤人选。来源用于定位和防止错单，不替代网关身份和每次工具授权。

| 员工命令 | 必需输入 | 最小返回 |
| --- | --- | --- |
| `entryWait` | 客户端、公司、根单编号、带版本的来源，会议同时核对议题 | 该单编号、负责人、等待版本、修订号、问题、期限和静默状态 |
| `entryEvidence` | 相同范围，另带等待版本、修订号、事件编号、证据和明确批准 | 已收、单号、模式、等待版本、下一修订号、是否重复 |

来源版本描述用户提交时确认的范围，等待版本描述原单的某次订阅，事件编号用于区分补证。按[入口查询](../../backend/src/modules/employees/application/entry.ts)保留最近八单和条件刷新，列表不增加问题、补证正文或等待票据。查询单项时先用既有索引排除无关工作，命中后读取有界空间快照核对有效绑定。SDK 的条件读取缓存到等待期限后重新计算。沿用员工库的主外键、来源索引、事务和正文存储，无新表、文件副本、长期轮询服务或额外模型提供方。

## 关键流程与设计取舍

1. 首次自主派工先核对负责人、目标、材料、范围和全单轮数。单人可独立完成，选择同事只给出协作范围。页面不指定工具调用次序。模型、插件、Skills 和 MCP 仍通过原有适配器与工具目录，[调度器](../../backend/src/modules/employees/application/scheduler.ts)按本轮权限和预算执行。
2. 负责人等待证据时释放执行位。其他工单可使用本人会话，不继承等待凭据。同人串行决策，不同员工可并行。只有等待中的有效根单能显示问题。问题按低信任文本展示，最多 240 个 UTF-16 码元。
3. 用户单独确认本次证据，最多 1,200 个 UTF-16 码元。页面在输入变更后清除确认，补证读写各限 10 秒，离开时取消请求。服务器重新检查来源、员工会话、授权、期限和等待版本，接受后先提交原单再唤醒。静默只收件，已有证据的等待项不能被覆盖。
4. 新观察由原员工结合本单证据与剩余额度重新判断。来源、员工后台和 SDK 沿用平台状态，不因收件而推断交付。停止只作用于目标工作树，撤权按实际受影响范围处理。调用次数、用量和未知费用保留在原账本。

## 异常与验证

过期、跨议题、来源版本错误或授权失效时拒绝新材料。丢失回执先核对原单，符合 M84 保留范围的原参数重放只返回既有收件结果，不触发第二次决策。不自动重发未知外部动作。降级前核账、停服并保留配套备份。旧程序的[恢复校验](../../backend/src/modules/employees/application/recovery-policy.ts)可能不识别新来源，须使用与旧程序匹配的升级前备份，并单独处理此后新增的记录。

- A140 用[入口选择](../../tests/entry-mode.test.mjs)及[目标与主管](../../tests/entry-goals.test.mjs)检查默认方式、独立授权、资格变化及兼容入口。
- A141 用[客户端](../../tests/entry-feedback-ui.test.mjs)、[服务端](../../tests/entry-feedback.test.mjs)和[请求协议](../../tests/entry-runtime.test.mjs)检查明确确认、状态失效、来源隔离和重放。见[前端设计](../../docs/architecture/entry-feedback-ui.md)和[服务端设计](../../docs/architecture/entry-feedback.md)。
- A142 用[跨入口工作循环](../../tests/loop-parity.test.mjs)和[SDK 联调](../../tests/sdk-integration.test.mjs)核对同一会话、用量、停止和撤权。[受控证据](../../docs/architecture/loop-parity.md)沿用 M87 合成场景，不能证明真实模型自主性、生产负载或实际扣费。
