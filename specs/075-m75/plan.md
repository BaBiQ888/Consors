# M75 员工长期记忆与经验沉淀 · 技术设计

[使用说明](../../docs/M75.md) · [工作台](../../docs/architecture/experience-desk.md) · [工具](../../docs/architecture/experience-tools.md) · [存储](../../docs/architecture/experience-store.md) · [验收](../../docs/acceptance/M75-M75.md)

## 职责与边界

员工从自己完成的工作中提出通用做法，用户独立确认。下一次工作只给指定员工开放所选方法。每名员工继续使用 M68 的同一会话，不共享其他人的方法、未确认提议或过往材料。模型可以跳过、查证、调整行动或求助。跨入口偏好须另外确认，M34 本地记忆与 M54 企业记忆不变。

## 入口与依赖

| 层 | 职责与实现 |
| --- | --- |
| 工作台 | [会话与授权](../../frontend/modules/employees/views/HarnessDesk.tsx)、[个人经验面板](../../frontend/modules/employees/views/ExperienceDesk.tsx)、[按人加载](../../frontend/modules/employees/hooks/useExperience.ts)、[工作单类型](../../frontend/modules/employees/hooks/harnessClient.ts)消费服务返回的事实，区分有权读取和实际调用。 |
| 共享契约与领域 | [文字与来源](../../shared/contracts/experience.ts)、[领域校验](../../backend/src/modules/employees/domain/experience.ts)、[准入](../../backend/src/modules/employees/domain/orders.ts)与[授权签名](../../backend/src/modules/employees/domain/turns.ts)处理人员、单据、角色和有效范围。 |
| 应用 | [命令](../../backend/src/modules/employees/application/commands.ts)分派到[经验服务](../../backend/src/modules/employees/application/experience-commands.ts)。[工具](../../backend/src/modules/employees/application/experience-tools.ts)经[目录](../../backend/src/modules/employees/application/tool-directory.ts)接入[运行时](../../backend/src/modules/employees/runtime.ts)。[调度器](../../backend/src/modules/employees/application/scheduler.ts)控制回合，[规划器](../../backend/src/modules/employees/application/planner.ts)组织可见观察。 |
| 适配与持久化 | [模型请求](../../backend/src/modules/employees/adapters/models.ts)、[请求协议](../../backend/src/modules/employees/adapters/decision-model.ts)、[看板投影](../../backend/src/modules/employees/adapters/board.ts)、[恢复](../../backend/src/modules/employees/application/recovery.ts)、[数据库入口](../../backend/src/modules/employees/adapters/sqlite.ts)、[经验表](../../backend/src/modules/employees/adapters/experience.ts)分别处理协议和存储。 |

## 数据与接口

沿用受保护的自主单接口。三种命令均指定员工和长期会话，响应仅包含 `entries` 与 `forgotten`。前者最多 12 条有效记录，后者只有当前尚存来源的遗忘编号。客户端与公司共同决定隔离空间。独立读取不加载工单快照。

- `experience` 查看本人经验。页面切换取消旧请求，并校验响应身份。
- `remember` 提交来源任务号、单行方法、manual 或 proposal、显式确认。核对本人及根单已交付，协作来源逐级检查回信，排除未转交分支及后代。采用提议必须与成功回执原文匹配。手动编辑按 manual。禁止循环、断链及回执歧义。
- `forget` 提交经验编号并二次确认。先停止相关未结束的整棵工作树，再删除有效内容。中断后宁可保留停止状态，不能带着撤销的授权重启。失败时刷新清单核实，不自动重放写入。
- `submit` 的可选 experience 数组仅包含 owner、session、id。限模型、成员本人、每人一条。引用进入幂等指纹和工具授权签名。未选择时保持旧单指纹。根单对界面仅返回授权过的 experienceOwners。子单编号的命名空间保留给平台，避免清单后用同号新建根单复活旧确认。

## 关键流程与设计取舍

1. 目标、最新回执、团队和剩余轮次共同决定可用工具。预留一次后续决策，整单额度不足时移除经验工具。每项工具每个任务最多成功一次。
2. 员工可用 propose_experience 提议方法，记录在来源任务中。用户完成确认后才写入独立表。授权某一条只开放读取工具。员工决定调用 recall_experience 后，工具只写状态回执。
3. 之后每一轮均重新核对成功回执、任务、本人会话和数据库授权，只把所选正文放入本人用户角色的观察。来源原文、内部编号、提议参数和其他员工的经验均不自动传入。历史数组上限 32,000 个 UTF-16 代码单元。提示与投影无法阻止模型在生成的消息中复述资料，确认时应去掉敏感信息。
4. 遗忘阻止以后查阅。已发送的请求、来源单内的提议、成果、备份及另存偏好各有自己的生命周期。

## 自主执行与可替换性

既有工作循环按结果决定继续、等待、求助、撤权或交付。同人串行，不同人并行，等待时释放决策位置。根单与子单共用最多 24 轮，连续三次相同工具错误转求助。接入不同模型、短任务运行库及插件时遵守[模型与工具接口](../../docs/architecture/decision-adapters.md)和[框架驱动契约](../../docs/architecture/pi-boundary.md)。[跨入口核查](../../docs/architecture/autonomy-review.md)记录各模式的现实边界。

## 资源与存储

SQLite 新表以空间、员工和来源为复合主键，外键指向既有员工会话。按空间、员工和编号精确查询，按最近确认时间展示，另有按根单清理的部分索引。遗忘后仅保留防重放所需键，清根时触发回收。每人最多 12 条，每条最多 240 个 UTF-16 代码单元。无独立文件、无后台扫描，读取不推进会话版本。客户端超时和切换时取消请求。工作单变化时的整板读取和长时间内存表现仍需单独评估。

## 异常与验证

[存储](../../tests/experience-store.test.mjs)验证外键、容量、索引、重启和回滚。[经验工具](../../tests/experience-tools.test.mjs)覆盖剩余轮次、提议和混合历史。[工作树](../../tests/experience-runtime.test.mjs)验证可跳过、查阅后改变行动、同事隔离与遗忘中断。[界面](../../tests/experience-desk.test.mjs)验证切人取消、提议来源、确认与派工。[协议替换](../../tests/decision-adapter.test.mjs)验证越权、计量和重复失败。

## 开源协作与维护

使用合成资料和临时数据库，无新增依赖。升级前停止服务、核对未决回执并备份完整数据库。新版本创建空表，不自动分析旧任务。回退时保存新库，恢复匹配旧版本的服务、前端和整库备份，重新检查此后发生的遗忘和撤权。按[项目规范](../../agent.md)单模块串行复验。

## 与 M76 工作状态的关系

原工作来源不代替经验确认或授权。每轮只读取本人获准的经验，状态列表不携带经验正文。见[统一设计](../076-m76/plan.md)、[实现](../../backend/src/modules/employees/application/planner.ts)与[复验用例](../../tests/experience-runtime.test.mjs)。
