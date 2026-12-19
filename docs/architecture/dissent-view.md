# M89 异议和取舍如何进入下一轮决策

[邀请流程](invitation-desk.md) · [协议](dissent.md) · [模型输入](../../backend/src/modules/employees/application/plan-turn.ts) · [决策状态](../../backend/src/modules/employees/application/loop-state.ts)

例如，编辑受邀核对展期，发现旧海报和主办方通知有矛盾。他可以交回核实后的结果，也可以指出争议和证据。发起人核对本单材料后决定如何处理，页面不会指定哪方胜出或要求额外投票。

## 每轮状态与可选工具

接受邀请前仍只接收当前问题和回应选项。接受后的员工可在本轮工具目录允许时用 `raise_objection` 向发起人提出异议。发起人看到的 `reply` 包含 `decision=object`、争议和依据，按原邀请的分项、版本和同事身份核对。若需继续查证，仍可选择其他获准工具。只有可以作出取舍时才提供 `resolve_objection` 说明。缺少依据时可以求助。

| 当前分项 | 模型计数 | 邀请卡 |
| --- | --- | --- |
| 正常交付 | done | 同事完成 |
| 提出异议，尚未取舍 | blocked | 异议待处理，显示争议和依据 |
| 采纳或维持原判断 | resolved | 发起人承担，保留异议与取舍依据，用户验收仍独立 |
| 决定改派 | blocked | 等待实际改派，不能仅凭意向更新接手人 |
| 重新发出邀请 | waiting | 只将新分项计入进度，旧版在历史中展开 |

`workState.invitations` 在有发起人承担的分项时才增加 `resolved`。模型只看到当前分项的回信和 `resolution`，保留未变项的原版本。已替换项、原始工具参数和内部调用编号不进入本轮协商观察。正文只作待核实材料。连续四次内部工具交替报错时暂停求助，收到新观察后重新判断。

## 显示与资源

[工作记录](../../frontend/modules/employees/hooks/harnessClient.ts)先过滤未转交分支。[邀请整理](../../frontend/modules/employees/hooks/invitations.ts)按发起任务、调用编号、分项、版本和提出人关联取舍。[邀请卡](../../frontend/modules/employees/views/InvitationProgress.tsx)分别列出同事交付和发起人承担的数量。长文本可通过键盘聚焦滚动。员工后台与同事协作页复用相同数据，不增加请求、订阅、会话或文件。

每个发起任务最多四个当前分项、三版。序列化观察仍限 32,000 个 UTF-16 码元。先为每条有效异议保留最多 2,000 个码元，为每个取舍理由保留最多 1,200 个码元，包含转义与关联字段。其余观察按组分配空间，长文本标注截断。已发请求仍需按原授权和回执核账。新旧服务降级边界见协议说明。

## 模块验证

构建后分开执行 `make test FILE=tests/dissent-planner.test.mjs` 和 `make test FILE=tests/dissent-desk.test.mjs`。[决策用例](../../tests/dissent-planner.test.mjs)核对改派隔离、长记录和无进展退出。[界面用例](../../tests/dissent-desk.test.mjs)用合成回信和打包页面验证版本匹配、未转交隔离及两页呈现。不涉及外部模型、供应商账单或生产压力。
