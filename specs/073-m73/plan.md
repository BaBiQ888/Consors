# M73 多人并行复核 · 技术设计

[使用说明](../../docs/M73.md) · [界面](../../docs/architecture/parallel-desk.md) · [通信协议](../../docs/architecture/parallel-messages.md) · [规划与演练](../../docs/architecture/parallel-planner.md) · [验收证据](../../docs/acceptance/M73-M73.md)

## 职责与边界

本单负责人可把互相独立的问题交给不同员工，同一员工继续使用 M68 的会话和排队机制。M69 按单、按人授予工具。参与者可读本单原文，分工不提供行级权限。复核不能批准文件、放宽工具范围或代替人工核账。

## 入口与依赖

| 分层 | 入口 | 责任 |
| --- | --- | --- |
| 前端 | [工作台](../../frontend/modules/employees/views/HarnessDesk.tsx)、[看板客户端](../../frontend/modules/employees/hooks/harnessClient.ts)、[样式](../../frontend/styles/harness.css) | 载入示例、确认名单和额度，按任务、调用和员工显示进度 |
| 领域 | [准入](../../backend/src/modules/employees/domain/orders.ts)、[本地演练](../../backend/src/modules/employees/domain/rehearsal.ts) | 校验人数、模式、决策轮次和重放指纹，分配行号并检查摘录 |
| 应用 | [运行入口](../../backend/src/modules/employees/runtime.ts)、[规划器](../../backend/src/modules/employees/application/planner.ts)、[通信](../../backend/src/modules/employees/application/messages.ts)、[调度](../../backend/src/modules/employees/application/scheduler.ts) | 生成本轮可选工具，派发和收回请求，按实际员工决定先后 |
| 存储与读取 | [恢复](../../backend/src/modules/employees/application/recovery.ts)、[原文引用](../../backend/src/modules/employees/adapters/review-sources.ts)、[看板](../../backend/src/modules/employees/adapters/board.ts) | 在原事务中保存任务和会话，重启核对原文归属，返回裁剪后的工作记录 |

## 数据与接口

沿用自主派工的提交与读取接口。只有本地演练可传 `parallelReviews: true`，共 3 至 5 人，最低轮次为 4 加复核人数的两倍。省略或关闭开关保持旧指纹。模型自行选工具，不接受强制多人演练。

一次 `request_reviews` 调用接收 `requests` 数组。每项只有 `to` 和 `text`，问题最多 1,200 个 UTF-16 代码单元。2 至 4 位收件人必须互异、获准且可联系。父单的 `sent` 按人记录同一 `call` 和总人数 `batchSize`。子单以 `received` 开始。父单按自身编号、`call` 和 `peer` 关联 `reply`。服务端写入 `done`、`help`、`stopped` 或 `withheld`，界面不从回信文本推测状态。

## 关键流程与设计取舍

1. M71 每次只选择一个动作。M70 检查可用人员和预算。投递前再次校验整组、祖先链和 4 次转交限制。除本次发送外，整单至少还须容纳每位同事一轮及汇总一轮。后续工具和追问继续消耗共享额度，最多 24 轮。
2. 复制任务列表和发起者的历史数组，先在副本追加全部子单与发件记录，通过后一次保存。避免每次发消息都深拷贝公司的所有员工和授权。旧单人请求保持原编号规则，多人子单编号额外包含收件人。
3. 发起者进入 `waiting` 并释放自己的执行位置。回复按来源与调用去重，允许逆序到达。只有最新一组收齐才转为 `queued`。模型可继续调查或求助。本地演练要求摘录一致并按名单顺序汇总。
4. M72 从已提交的收发记录恢复等待状态。撤权或停止终止任务树。外部调用结果不明时等待核账，重启不自动重发。

## 资源与存储

发件人等待同事时不持有持续执行的模型请求，不为每组另建轮询或定时器。模型单次超时 90 秒，历史序列化上限为 32,000 个 UTF-16 代码单元。最新一组各自保留问题及回信的空间。页面沿用修订号查询，无变化只取标记，会话增量沿用原接口。首次读取或任务变化仍可能读取整个公司看板，子单省略原文字段。进度按所选单据计算，无需逐人请求。

沿用 [SQLite 适配器](../../backend/src/modules/employees/adapters/sqlite.ts) 和 `m72_state(scope PRIMARY KEY, body)`。按客户端和公司组成的键等值读取，命中既有主键索引。启动恢复遍历全部空间。任务位于 JSON 内，没有独立子表或可供外键引用的行，暂不增加索引或附件。会话更新与任务写入同一事务。超过 128 个 UTF-16 代码单元的重复原文字段改存 `sourceFromRoot`，还原时核对根单、直接上级、名单、引擎、收发双方和问题。工具观察与真实回信单独保留。清除已结束工作单时整棵树一并移除。

[运行测试](../../tests/parallel-runtime.test.mjs)中，两个复核子单共减少 30,068 字节的序列化快照。该样本不衡量 SQLite 文件大小、进程峰值或长期内存增长。每次任务写入仍需序列化所在空间，积累的长历史会增加读写成本。

## 异常与验证

- [消息](../../tests/parallel-messages.test.mjs)验证无效收件人、重复派发、越权、过期回复和部分求助。
- [规划](../../tests/parallel-planner.test.mjs)验证工具可见性、逆序回信、裁剪与单人兼容。
- [界面](../../tests/parallel-desk.test.mjs)验证载入与重新授权、进度、同毫秒事件和协作展示。
- [运行](../../tests/parallel-runtime.test.mjs)验证五人交错、部分重启、损坏引用、撤权、受控计量和待核对。真实供应商的人员选择及费用仍须单独复验。

## 开源协作与维护

遵循[全局规范](../../agent.md)，按[本轮命令](../../docs/acceptance/M73-M73.md)一次只验证一个受影响模块。测试只用临时公司与合成资料。本次无新增依赖。旧记录兼容读取，前后端须一起升级。旧服务无法还原新引用或汇合多人回复。升级前停服并备份完整数据目录及浏览器存档。回退前核账、结束相关任务、停服另存当前数据，再配套恢复旧程序和旧备份。

## 0.78.0 员工自主协商与动态任务拆解

多人复核继续按一次调用收齐。与版本化分工混用时，[模型上下文](../../backend/src/modules/employees/application/planner.ts)同时保留最近一次复核和当前有效的分项。[工作单读取](../../backend/src/modules/employees/adapters/board.ts)隐藏未转交分支及其后续记录。见[混合上下文](../../tests/negotiation-planner.test.mjs)和[看板隔离](../../tests/negotiation-runtime.test.mjs)。详见 [M74 技术设计](../074-m74/plan.md)。
