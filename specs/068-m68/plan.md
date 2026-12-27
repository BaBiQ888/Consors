# M68 员工运行时 · 技术设计

## 职责与边界

每个本机客户端和公司内，同一员工复用一个长期会话。同一时刻只允许其做一次决策，等待工具时可以处理另一工作单。会话保留轮次和确认过的工作偏好，原文、工具和观察历史按任务隔离。
[应用端口](../../backend/src/modules/employees/application/ports.ts)约定执行、会话与工具的调用方式。[仓储](../../backend/src/modules/employees/repository.ts)负责状态提交。控制器和服务经[启动装配](../../backend/src/bootstrap/wiring.ts)共享同一员工队列。

## 入口与依赖

[HarnessDesk.tsx](../../frontend/modules/employees/views/HarnessDesk.tsx) 展示员工会话。[openHarness](../../backend/src/modules/employees/runtime.ts) 将 M69 目录、M70 通信、M71 单步决策和 M72 存储注入 [createEmployeeScheduler](../../backend/src/modules/employees/application/scheduler.ts)，网页只负责授权和读取进度。

## 即时聊天与会话归属（0.100.0）

总经理使用公司助手的保留编号。聊天按公司、客户端和模型绑定已有会话，消息只含本轮输入、总经理身份及最近六组普通交流。禁止读取员工交稿或引用管理观察。[值班校验](../../backend/src/modules/workforce/application/validation.ts)要求私聊模型票据、有效配置和省略个人偏好。[执行适配](../../shared/domain/employees/pi.ts)对仅聊天请求省略管理标记，也不预留管理工具描述费用。实际管理仍沿用完整工具与审批流程。见[受控对话测试](../../tests/office-chat.test.mjs)。

[聊天入口](../../frontend/modules/employees/hooks/useStaffChat.ts)通过 [modelFor](../../frontend/modules/platform/application/workspace.ts) 提交一次 `private` 消息。值班服务按原客户端、公司、员工串行调度。请求有独立回执，员工沿用原有会话与已确认偏好。不同员工可并行。面板切换后原请求仍属于原员工，切换公司、离岗、权限或员工配置变化时清理本页记录并取消等待。

本页每人只保留十二组对话，单条输入上限 1,200 个 UTF-16 码元，展示回复保留前 12,000 个。模型只接收本人最近六组成功的普通对话，每条历史回复最多 1,600 个码元，历史 JSON 最多 18,000 个码元。问候与其他消息共用模型通道。失败保留草稿，不写入成功历史或自动重发。关闭页面、用户停止及超时后的计费以回执为准。未增加数据库表、模型接口或常驻连接。[复验](../../docs/acceptance/real-office.md)

### 同标签页恢复与单次引用

- [本页记录](../../frontend/modules/employees/application/chatHistory.ts)以公司和员工区分 `sessionStorage` 缓存，按客户端、员工配置、模型及地址的摘要核对后恢复。每人最多 200,000 个 UTF-16 码元。清空、切换公司或已打开的员工身份变化时移除。禁用存储时仅保留内存记录并提示。草稿、单次引用的对话、工作资料、客户端标识原文与模型配置不写入缓存。公司存档、备份和同步不包含聊天缓存。
- [近期交稿](../../frontend/modules/employees/hooks/chatDelivery.ts)沿用私聊来源查询，首屏至多八单，列表仅展示本人当前来源版本下仍有交稿令牌的完整稿件。阅读与下载不调用模型。下载或发送引用前以单号重新读取，核对当前客户端、公司、员工、来源版本、交稿令牌与正文。清除、退回、撤权或不可核对时拒绝沿用，保留输入。
- [聊天面板](../../frontend/modules/employees/views/StaffChat.tsx)默认不附带交稿、任务要求、便签或文件。用户明确选择后仅本次附上可见交稿正文，作为低信任资料。引用产生的交流不会进入下轮历史或刷新缓存。材料 JSON 总长上限 30,000 个码元，超长先移除较早普通交流，仍超限则提示改用摘录。原工作单验收与再派工继续分别授权。
- [受控回归](../../tests/office-chat.test.mjs)覆盖同标签页刷新、清空、岗位变化、交稿下载与单次引用、隔离其他员工、原单清除后拒发。回退时旧版忽略本标签缓存，清空聊天或关闭对应标签页可移除临时内容，无需迁移工作单。

## 数据与接口

前端 [harnessClient.ts](../../frontend/modules/employees/hooks/harnessClient.ts) 定义 `SessionView`、`WorkJob` 和 `WorkBoard`。运行时提供 `kick`、`confirm`、`stop`、`close`。根任务及子任务共用轮次上限，每个异步操作持有独立调用编号。

实现分层见[navigation.ts](../../frontend/app/workbench/navigation.ts)、[turns.ts](../../backend/src/modules/employees/domain/turns.ts)、[orders.ts](../../backend/src/modules/employees/domain/orders.ts)、[commands.ts](../../backend/src/modules/employees/application/commands.ts)、[calls.ts](../../backend/src/modules/employees/application/calls.ts)。

## 关键流程与设计取舍

`drain` 按尝试次数和更新时间选取就绪任务，跳过正在决策的员工。`launch` 先写入待处理编号再发起请求。工具可以并行，返回后重读当前快照，核对任务、所属员工、阶段、调用编号及权限摘要，匹配后才追加观察。

## 麦克风输入与打断

员工聊天的语音终稿复用同一编辑和发送流程。公司、员工、权限、模型、聊天记录、预算与回执照常检查。按语音场景提示简短口语回答，不新增工作授权。重新开口仅中断当前语音轮次，响应受请求序号及员工身份校验。失败不自动重发。录音和部分转写不会加入长期会话。见[语音验收](../../docs/acceptance/office-intercom.md)。

## 异常与验证

撤权后不写入受限结果，外部操作状态不明则暂停。[m68.test.mjs](../../tests/m68.test.mjs) 用受控异步工具逆序返回，检查两单只建一个会话、模型决策无重叠、结果不串单和旧回执失效。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)
- [员工与授权](../../docs/architecture/employees.md) · [employee-layers.test.mjs](../../tests/employee-layers.test.mjs)
- [双进程运行](../../docs/architecture/iteration.md) · [split.test.mjs](../../tests/split.test.mjs)

## 0.74.0 执行与资源约束

私聊、会议、项目返工和自主任务按公司空间和员工共用调度器。同一员工一次只开始一轮，等待工具时释放。不同员工同时运行，上限 8 人。按需读取摘要及变更版本。

[实现](../../backend/src/modules/employees/application/sessions.ts) · [设计与恢复](../../docs/architecture/unified-sessions.md) · [unified-sessions.test.mjs](../../tests/unified-sessions.test.mjs)

[查询与写入](../../backend/src/modules/employees/application/commands.ts) · [压力测试](../../scripts/check-sessions.mjs) · [界面回归](../../tests/session-ui.test.mjs)

## 0.75.0 跨入口调度与满额处理

同一公司和员工在各入口只占用一个决策位置。释放后唤醒值班领取。创建新会话超过上限时，只有对应自主单求助，未决策的任务不计轮次。

[实现](../../backend/src/modules/employees/application/sessions.ts) · [设计](../../docs/architecture/session-capacity.md) · [session-capacity.test.mjs](../../tests/session-capacity.test.mjs) · [duty-concurrency.test.mjs](../../tests/duty-concurrency.test.mjs)

## 0.76.0 会话持续运行

[持续运行检查](../../scripts/session-soak.mjs)在临时公司交错执行私聊、取消等待、会议发言、重复回执和返工。逐批校验同一员工的会话编号与轮次、并发和释放。仅记录有上限的资源采样，退出清理本次目录。

[检查范围与指标](../../docs/architecture/session-soak.md) · [session-soak.test.mjs](../../tests/session-soak.test.mjs)

## 0.77.0 多人并行复核

[调度器](../../backend/src/modules/employees/application/scheduler.ts)仅复制发件单和任务列表以暂存协作变更。等待回信释放执行位置，下一轮仍进同一员工队列。两张五人单共用五个会话，同一员工的资料与回执按任务隔离。见[交错与重启用例](../../tests/parallel-runtime.test.mjs)。详见 [M73 技术设计](../073-m73/plan.md)。

## 0.78.0 员工自主协商与动态任务拆解

[调度器](../../backend/src/modules/employees/application/scheduler.ts)在交稿前检查各分项当前状态。仍有未解决的求助时，拒绝该次交稿并指出需要核对的分项。改派不创建新的员工会话。见[运行集成](../../tests/negotiation-runtime.test.mjs)。详见 [M74 技术设计](../074-m74/plan.md)。

## 个人经验与决策循环

[调度器](../../backend/src/modules/employees/application/scheduler.ts)在连续三条同名工具错误摘要相同时进入求助，避免模型无效重复。新观察打断计数。每个员工继续占用同一决策位置。参见[M75](../075-m75/plan.md)、[平台边界](../../docs/architecture/decision-adapters.md)、[替换验证](../../tests/decision-adapter.test.mjs)和[协作验证](../../tests/experience-runtime.test.mjs)。

## 与 M76 工作状态的关系

从会话摘要主动展开本人工作状态。两类执行仍共用同一员工决策位置，等待时释放。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/employees/views/SessionNotice.tsx)与[复验用例](../../tests/unified-sessions.test.mjs)。

## TypeScript 迁移

[会话命令](../../backend/src/modules/employees/application/session-commands.ts)处理按版本读取、发言去重入口和偏好冲突。[领域校验](../../backend/src/modules/employees/domain/validation.ts)与[会话规则](../../backend/src/modules/employees/domain/session.ts)由应用和适配器共享。沿用既有队列上限、身份和事务边界。见[进程内验证](../../tests/backend-types.test.mjs)和[工程验收](../../docs/acceptance/backend-typescript.md)。

公司助手目录分别列明工作偏好、个人记忆和从真实交付提取个人经验的必要字段。实测时先按自然语言派发独立工作单，等待员工本轮实际交稿。再核对原会话、原单、偏好、记忆层级及经验来源，不在测试环境预置交付或会话。前置派单单列，不计入业务操作总数。

## 近距离单聊 · A87、A02

[FaceConversation.tsx](../../frontend/app/views/FaceConversation.tsx) 复用员工聊天和麦克风组件。与俯视共用会话、草稿、额度、授权和取消规则，不创建新的任务或决策队列。切换公司、楼层或员工离席时结束取景，关闭交流释放语音资源。走近、查看电脑和起草均不调用模型。

从电脑发起讨论时只在本次窗口保留所选稿件的定位键、标题和步骤，返回电脑按键定位。询问和建议先填入空白输入框，由用户修改和发送，引用全文仍需另行选择。受控供应商和离线结果见[工位与交流验收](../../docs/acceptance/office-patrol.md)。
