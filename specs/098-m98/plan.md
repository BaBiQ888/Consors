# M98 企业知识库、RAG 与组织知识共享

[需求](spec.md) · [操作与备份](../../docs/M98.md) · [验收](../../docs/acceptance/M98-M98.md)

## 职责与边界

服务端知识库提供受控检索与出处核实。管理员确认允许员工模型使用的资料，员工依据工作目标自主决定是否查证。M15 浏览器资料和 M90 本人记忆保持原处，均不会自动上传或扩大可见范围。M95 声明式插件不能直接访问库文件。员工复用长期会话，每项任务只看本项的检索观察。

## 入口与依赖

- [管理员命令](../../backend/src/modules/knowledge/cli.ts)从标准输入读取单条有界 JSON，[用例和端口](../../backend/src/modules/knowledge/application/catalog.ts)校验审批、版本、范围与配额，[本机仓储](../../backend/src/modules/knowledge/adapters/sqlite.ts)实现原子写入与只读查询。[PostgreSQL 办公进程](../../backend/src/bootstrap/postgres-services.ts)也可启用这份独立本机资料。
- [装配点](../../backend/src/modules/employees/runtime.ts)注册[只读工具](../../backend/src/modules/employees/application/knowledge-tools.ts)。[决策端口](../../backend/src/modules/employees/model-ports.ts)、[费用与授权复核](../../backend/src/modules/employees/adapters/models.ts)、[单轮决策](../../backend/src/modules/employees/application/plan-turn.ts)、[调度](../../backend/src/modules/employees/application/scheduler.ts)和[循环控制](../../backend/src/modules/employees/application/loop-state.ts)沿用原有运行时。[员工工作台](../../frontend/modules/employees/views/HarnessDesk.tsx)显示工具名，记录保存版本化出处。

## 数据与接口

独立 SQLite 版本 9802。旧版 9801 可只读打开，首次成功写入时在同一事务中升级。授权有效期与失败回退见 [M105](../105-m105/plan.md)。sources 以空间摘要、公司和资料编号为复合主键，readers 加员工编号作主键，外键级联清理。by_reader 依次覆盖空间、公司、员工、会话和资料编号，先筛授权，再按资料主键连接并核对期限、项目及版本。用户列表只发元数据，单次最多 32 条。查证按引用精确定位，检索只遍历获准原文。每空间公司 32 份、全库 1024 份，每份最多 4096 字符、48 行、16 个读者。更新、单独替换读者和范围、撤权、删除在立即事务内核对旧版本。更新和重新收录均换随机版本，撤权清除读者并换版。仅保留当前版本，旧出处不会自动指向新文。每次操作独立打开和关闭连接，不排队等待锁，无索引副本、驻留查询缓存或外部向量服务。

## 关键流程与设计取舍

1. 待接单邀请、外部应用工单和本地演练不开放检索。校验原文核查能力、员工会话、工作团队及当次空间，项目限定资料另需根单的目标项目或正文返工来源和准确版本。检索授权不依赖模型自报范围。
2. 模型只见 search_knowledge(query)。[本地检索](../../backend/src/modules/knowledge/domain/retrieval.ts)按行及列分块，复用[原混合检索](../../frontend/modules/knowledge/application/retrieval.ts)的[中英文概念词典](../../shared/contracts/knowledge.ts)，每段和每个查询最多提取 8 个概念，与中文双字和词项一起按覆盖数召回前 24 段，按正文命中数、连续短语和标题匹配重排。选择首条，将检索词替换为出处交给调度器。每任务最多两次成功调用，未命中也占一次，失败仍计决策额度。
3. 工具执行重新定位原文，日记只存出处。下一轮仅向员工模型的低信任观察补入标题与片段。每轮按回执复查，授权消失即省略旧片段。发送前再校验引用，模型响应后再查一次，在途撤权则保留实际用量并拒绝该决策。已发内容、已完成交付及用户自建副本无法撤回。

## 异常与验证

- A168 [管理命令和仓储](../../tests/knowledge.test.mjs)覆盖显式确认、修订冲突、出处失效、撤销、删除和重新收录。
- A169 [工具与受控模型](../../tests/knowledge.test.mjs)覆盖项目版本、空间、员工、邀请和应用隔离，核查工作单不留正文、原会话停用、发送前与在途撤权。
- A170 [检索与配额](../../tests/knowledge.test.mjs)比较合成问题的候选召回和重排首位，[既有混合检索](../../tests/m38.test.mjs)核对词典兼容性，检查长行、Unicode、输入边界和损坏库。无法打开时本轮省略可选工具，如已准备发送的引用无法复核则中止该轮。停止服务、移除配置即可回退，主库无需迁移。

## 可选管理页

[本机管理页](../../frontend/modules/knowledge/views/ServerLibrary.tsx)通过工作台命令发送显式操作。[装配](../../backend/src/modules/employees/runtime.ts)仅在配置数据库及独立管理凭据时注入[管理用例](../../backend/src/modules/knowledge/application/operator.ts)。工作台身份决定空间，命令不能提供空间。列目录只读元数据和当前员工会话编号，写入前核对读者会话。项目范围与目标项目或正文返工入口复用版本摘要。[公司助手](../../frontend/modules/employees/application/companyKnowledge.ts)仅可查看元数据及提出待确认变更。凭据由本机管理连接在发送时附带，不向模型公开。管理凭据为主机级权限，禁止交给工具、员工模型或共用账号。管理页不提供读回原文或单独查证命令。[测试](../../tests/knowledge.test.mjs) · [限制与回退](../../docs/acceptance/office-follow-up.md)
