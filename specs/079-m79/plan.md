# M79 员工长期上下文与记忆系统 · 技术设计

> 0.94.0 更新。[M90](../../docs/M90.md) 支持更正时换用本人新的可见交付，压缩仍保留原来源。

[需求](spec.md) · [验证任务](tasks.md) · [使用说明](../../docs/M79.md) · [验收记录](../../docs/acceptance/M79-M79.md) · [平台规划](../../docs/roadmap/M79-M86.md)

## 职责与边界

沿用客户端、公司、员工唯一的长期会话。本人模型可结合当前目标、最新证据和已确认的习惯选择下一步。同人决策串行，等待时释放位置，异人可并行。管理记忆不建立新会话、不消耗决策轮次。每张单保留自己的工作历史、工具许可和计费。

长期上下文包含岗位和已确认偏好、M75 按单授权的个人经验、M79 明确保存的摘要以及本单获准的观察。只有本轮获准内容能进入模型输入。长期摘要经人工确认压缩，原工作历史按预算裁剪。员工通过既有 `propose_experience` 提出方法，不能自行持久化未经确认的内容。旧业务入口、离线演练、企业记忆与这套授权相互独立。运行时与入口迁移见 M80–M81。

## 入口与依赖

| 层次 | 实现 |
| --- | --- |
| 会话管理 | [管理面板](../../frontend/modules/employees/views/MemoryDesk.tsx)与[请求处理](../../frontend/modules/employees/hooks/useMemoryDesk.ts)负责来源、二次确认、迟到回执与过期草稿，见[界面设计](../../docs/architecture/memory-desk.md) |
| 派工授权 | [派工页](../../frontend/modules/employees/views/HarnessDesk.tsx)、[目录选择](../../frontend/modules/employees/views/MemoryChoice.tsx)、[读取与失效](../../frontend/modules/employees/hooks/useMemoryIndex.ts)和[工作单类型](../../frontend/modules/employees/hooks/harnessClient.ts)核对参与人和目录版本，见[派工设计](../../docs/architecture/memory-choice.md) |
| 接口与业务规则 | [共享契约](../../shared/contracts/memory.ts)、[路由](../../backend/src/modules/employees/application/commands.ts)、[记忆命令](../../backend/src/modules/employees/application/memory-commands.ts)、[工作准入](../../backend/src/modules/employees/domain/orders.ts)、[调用授权](../../backend/src/modules/employees/domain/turns.ts)和[看板](../../backend/src/modules/employees/adapters/board.ts)分别处理输入校验、范围、重放和最小投影 |
| 自主循环 | [运行时](../../backend/src/modules/employees/runtime.ts)组装[工具](../../backend/src/modules/employees/application/memory-tools.ts)、[轮次规则](../../backend/src/modules/employees/application/loop-state.ts)、[调度](../../backend/src/modules/employees/application/scheduler.ts)、[模型适配器](../../backend/src/modules/employees/adapters/models.ts)与[规划器](../../backend/src/modules/employees/application/planner.ts)，见[读取契约](../../docs/architecture/memory-tools.md) |
| 持久化 | [SQLite 入口](../../backend/src/modules/employees/adapters/sqlite.ts)、[记忆仓库](../../backend/src/modules/employees/adapters/memory.ts)和[工作恢复](../../backend/src/modules/employees/application/recovery.ts)处理初始化、索引、版本和引用，见[存储设计](../../docs/architecture/memory-store.md) |

## 数据与接口

沿用受保护的 `POST /api/harness`，命令需携带 `client`、`company` 和 `op`。员工管理命令绑定 `owner` 与 `session`。目录版本和记忆编号各为 32 位小写十六进制串。初始空目录版本为全零。版本用于判断过期，不授予访问权。

| 操作 | 输入与返回 |
| --- | --- |
| `memory` | 本人管理清单 `{owner,session,revision,entries}`，至多 8 条，每条含 `id,title,text,updated` 及可选 `source`。展开时加载 |
| `memoryIndex` | `members` 为 1–8 名不重复的在单员工及其会话。按请求顺序返回 `items`，每项只含 `owner,session,revision,titles`，不读取工作快照或摘要正文 |
| `saveMemory` | `approved=true`、`revision,title,text`，新建可附本人已交付可见工作编号 `source`，编辑只附 `id`，不可替换来源。返回当前管理清单 |
| `forgetMemory` | `approved=true`、`revision,id`。删除对应行并轮换版本，返回当前清单。清空后仍保留最后版本 |
| `submit`、`continue`、`rework` | 模型派工可带非空 `memories`，每人仅一组 `{owner,session,revision}`。未授权则省略。根单看板仅投影 `memoryOwners`，正文与标题不会因授权写入工作树 |
| `recall_memory` | 仅本人模型可选，参数为当前目录从 1 起的 `slot`。执行复查会话、版本、调用编号、真实槽位、剩余轮次及已读记录。成功回执只保存编号、槽位和固定短文字 |

## 关键流程与设计取舍

1. **提炼与更正**　可直接填写，也可从本人交付或员工提议中提炼。按 M75 可见交付链检查协作来源，禁止通过未转交分项取得材料。摘要始终由操作者独立确认。标题、摘要上限分别为 32、480 个 UTF-16 单元。拒绝控制字符、首尾空白和规范化后重名。来源工作可独立清除。
2. **新单选择**　保存时说明未来派工默认勾选该员工的目录。授权前可按人排除，切页、移除再加入或刷新都保留同一草稿内的排除选择。目录异常时需要重试或显式跳过。派工签名和工具授权包括本人会话与目录版本。服务先识别完全相同的派单重放，再对新单检查版本、人员、模型和可读范围。旧单没有授权时保持原始指纹和行为。
3. **按需读取**　每轮预算入口按需获取获准标题，系统消息仅附固定安全说明。模型在用户消息看到本人的 `memoryIndex`。工具成功后仅凭该任务内有效且唯一的调用回执，在下一轮按版本取回相应正文并投影至 `history`。预留下一轮额度，每项任务至多读两条不同摘要。模型可跳过、核实新证据、协作、求助或交付。旧工作、其他员工和子项不会自动得到调用者的记忆。工具不能提升权限，提示词无法保证模型不会转述已见内容。
4. **撤回与恢复**　先预检版本、来源、身份、容量、重复与修改内容。写操作用既有 `stopMany` 停止仍引用该员工目录的工作树，并记录撤权原因。已发结果不明时保留核账入口。再在 SQLite 保存点中重检、修改、换版。若第二步失败，工作保持停止，用户需核对旧目录和工作记录。此顺序防止重启继续使用已撤回的许可。模型发送和计费登记前再次验证版本，迟到回执不能复活被停止的工作。

## 存储与性能

`employee_memory_versions(space,owner)` 外键指向既有员工会话，`employee_memory(space,owner,id)` 的外键指向版本表，删除空间逐级清理。采用主键顺序限定本人目录，按 `(space,owner,title_key)` 唯一索引防重复。目录读和管理读各有固定上限。按槽取正文最多跳过七行。变更时仍需要读取空间工作快照确定撤权范围。版本轮换与工作修订号独立。

每单至多 8 名授权员工。每个任务至少留出下一轮，读取正文与本单资料、旧稿、协作观察共享 32,000 个序列化 UTF-16 单元的历史预算。每张工作树仍共享至多 24 轮。页面按需请求，切换和卸载时释放定时器与请求。没有新增常驻轮询、独立附件或向量服务。标题和已读正文可能多轮发送，实际费用由接收方账单决定。

## 异常与验证

- [命令](../../tests/memory-commands.test.mjs)、[存储](../../tests/memory-store.test.mjs)覆盖隔离、过期、撤权停单、在途核账、迁移、回滚与索引。[模型工具](../../tests/memory-tools.test.mjs)验证读与不读、新证据优先、双人隔离、长历史和重启。
- [管理界面](../../tests/memory-desk.test.mjs)、[派工选择](../../tests/memory-choice.test.mjs)、[本机 HTTP](../../tests/harness.test.mjs)核对人、目录、回执和三单连续性。[统一会话](../../tests/unified-sessions.test.mjs)、[个人经验](../../tests/experience-runtime.test.mjs)、[返工](../../tests/rework-tools.test.mjs)和[模型协议](../../tests/decision-adapter.test.mjs)独立回归。
- 升级前停服备份数据库与浏览器存档，同步切换前后端，旧会话初始无长期记忆。回退前停止派工，核对未决请求和费用，保留升级期间必要记录，恢复原程序与升级前的配套备份。避免将含新授权的数据直接交给不认识该字段的旧服务。

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/employee-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。
