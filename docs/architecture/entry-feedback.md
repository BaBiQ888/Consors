# M88 原入口按单补证

[入口状态](entry-query.md) · [等待和唤醒](wake-status.md) · [命令分派](../../backend/src/modules/employees/application/commands.ts) · [补证适配](../../backend/src/modules/employees/application/entry-feedback.ts)

## 命令与可见范围

来源卡沿用原有索引摘要。只有负责人明确选择等待补证后，操作者才可在原入口查看该单的等待问题。等待问题是低信任的模型文本，不可作为系统指令或扩大授权的依据。卡片里的等待摘要可能来自同事分项。分项问题、审批、静默和恢复仍在员工后台处理。

通过现有员工命令发送，公共参数为 `client`、`company`、`op`、根单 `id` 和带版本的 `origin`。来源版本与等待版本是两个不同的字段。来源须匹配已提交根单的类型、编号、议题和 `origin.version`。旧来源没有版本时不能用此路径。来源只是定位和防止错单的依据，身份仍由网关和公司范围决定。

| 命令 | 额外参数 | 返回 |
| --- | --- | --- |
| `entryWait` | 无 | 根单 `id`、`owner`、等待 `version`、`revision`、`reason`、`expires`、`quiet` |
| `entryEvidence` | 等待 `version`、`revision`、`eventId`、`text`、`approved: true` | M84 收件回执，含 `accepted`、`id`、`mode: evidence`、`version`、提交时修订加一的 `revision` 和 `duplicate` |

## 行为和异常

- [来源校验](../../backend/src/modules/employees/application/entry.ts)沿用停止操作的根单、模型模式和版本检查。[等待队列](../../backend/src/modules/employees/application/wake-queue.ts)核对证据订阅、期限、员工会话、授权和工作绑定。问题最多 240 个 UTF-16 码元，补充材料最多 1,200 个，不接收额外字段。
- 写入先核对同一等待版本、修订、事件编号及正文。原回执丢失时按原参数核对，符合 M84 保留范围的重复请求只返回已收件，不重新调度。不得把过期或已冲突的正文自动投给新订阅。跨单、撤权或过期的首次提交会被拒绝。
- 新材料先持久化再唤醒原工作。静默时只排队，须由用户从员工后台恢复。收件不代表完成。员工取得原执行位后按原有工具权限和剩余额度重新决定交稿、求助或其他行动。调用失败、回执未知和人工审批沿用原有处理途径。
- 每次只核对指定根单。先用既有工作状态索引排除公司、类型、来源编号和根单编号不匹配的请求。命中后读取一次有界公司快照，核实议题、工作和会话绑定。无整板投影、额外模型调用、监听器、长期缓存或新数据表。列表不增加问题、补证正文或令牌。
- 停用新入口后保留 M84 员工后台补证能力。降级前先核对已收件记录和在途调用，避免重复投递。没有存储迁移。

## 验证

单独执行 `make test FILE=tests/entry-feedback.test.mjs`。[用例](../../tests/entry-feedback.test.mjs)使用临时员工库和受控模型，覆盖新证据改变原单结果、同人跨入口、来源与议题错配、过期、撤权、静默重启、重复确认、同事隔离以及索引未命中。真实模型判断和生产负载需要单独复验。
