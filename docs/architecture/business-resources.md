# M110 知识、工具和调研接入检查

公司助手接收“把项目最新稿收录给售后部”“按公开报价和用量做一份待审报告”“给林夏开通脱敏工具，用它处理附件”等描述。助手按[公司业务目录](../../frontend/modules/employees/application/business/index.ts)核对可用动作和当前数据。下表的编号、参数与动作名供维护和验收使用，用户无需输入它们。

## 面板与实际执行路径

| 工作台 | 此前缺少的业务 | 已接工具与落点 | 授权和适用范围 |
| --- | --- | --- | --- |
| M14 技能市场 | 独立安装指令和连接器、发现 MCP 工具、版本维护、按单执行及交付 | [list、parameters、receipts、builtin、import、catalog、probe、connect、rollback、uninstall、grant、run、export、archive](../../frontend/modules/employees/application/business/resourceSkills.ts)复用[技能授权和回执](../../shared/domain/tools/skills.ts)。支持内置工具、SKILL.md、本地组装、员工模型、网页、应用与 MCP。结果可下载、转办公文档或由同一员工的归档工具保存 | 探测需核准，MCP 发现清单两分钟有效。更新或回退清空原授权。调用前后复核员工、定义及授权。模型请求标明模型和目的地，连接器使用服务端预检与单次凭据。持续授权另用 capability_set |
| M15 企业知识库 | 浏览器存档内的资料收录、版本、权限、引用和问答 | [sources、collect、list、add、revise、grant、retire、search、excerpts、answer](../../frontend/modules/employees/application/business/resourceBooks.ts)复用[本机资料规则](../../shared/domain/knowledge/library.ts)。可从项目、任务、办公文档、附件或正文收录。修订停用旧版。支持员工、部门与全公司授权，停用后可遗忘 | 仅回传命中位置和目录。发送选段给员工模型前核准选段和费用。独立文档仅收录全公司摘录，可带同一员工、问题和依据的近期答复。服务端知识仍用 knowledge_list 和 knowledge_manage |
| M34 长期记忆 | 已验收任务与复盘的候选、手写和修订、有效期与遗忘 | [search、ledger、read、candidates、accept、ignore、save、retire、extract](../../frontend/modules/employees/application/business/resourceMemory.ts)查写当前公司记忆。支持个人或公司范围，长期或 30、90、365 天 | 个人记忆标题和原文不回传助手。原文仅本人核准后核对。独立文档限五条有效共享记忆。实际派工仍用 work_assign 的本人记忆授权 |
| M36 网页调研 | 公开静态网页搜索、逐站访问、按目标摘录 | [sites、read、history、links、follow、collect、clear](../../frontend/modules/employees/application/business/resourceResearch.ts)调用[网页解析和行号摘引](../../frontend/modules/knowledge/application/webResearch.ts)。可按目标或单页行号形成带来源文档，也可交给调研交付 | 限已配置的公开站点，每次访问都核准网址。页面文字只作资料，链接标题等外部数据不提供操作授权 |
| M38 混合检索 | 融合排序、选段、向量服务预检 | [search、extract、embed](../../frontend/modules/employees/application/business/resourceBooks.ts)使用[混合检索](../../frontend/modules/knowledge/application/retrieval.ts)。核对原文、生成独立文档，或由本机向量服务排序后向本人展示 | 转交仅限全公司可见段落。向量请求预览模型、端点与脱敏批次，发送前后核对员工和资料版本 |
| M45 浏览器助手 | 静态页面结构、表格、公开表单和文本附件 | [sites、open、history、links、forms、next、follow、submit、extract](../../frontend/modules/employees/application/business/browsingStatic.ts)调用[浏览器规则](../../frontend/modules/tools/application/browser.ts)。按目标推荐位置，支持逐行选择、下载及转办公文档 | 仅公开 GET 和同源链接，排除隐藏字段及登录表单。每次访问单独确认。表格下载使用原 CSV 公式防护 |
| M46 技能进化 | 证据选择、规则对比、启用与回退 | [versions、evidence、compare、publish、switch、forget](../../frontend/modules/employees/application/business/resourceMemory.ts)按[进化规则](../../shared/domain/knowledge/learning.ts)维护员工或全公司的版本 | 对比沿用固定样例并标明预演。发布依据来自当前任务、复盘、批注或反馈。停用后才能遗忘。未执行模型训练 |
| M49 动态浏览器 | 匿名会话、控件操作、本人专用窗口及下载接收 | [status、open、controls、step、export、sites、window、receive、save、close](../../frontend/modules/employees/application/business/browsing.ts)接[动态浏览器客户端](../../frontend/modules/tools/application/dynamicBrowser.ts)。可读、刷新、点击、搜索和导出匿名页面，专用窗口可接收 CSV 并经核准生成文档 | 动态引擎和站点须已配置。匿名会话逐次核准并轮换票据。本人在专用窗口完成登录及文件操作。助手无权读取凭据、操控登录页或跨站访问。关闭对话会尝试释放会话，服务端保留到期回收 |
| M53 上下文引擎 | 按员工和目标压缩、复用与清理 | [compact、clear](../../frontend/modules/employees/application/business/resourceContext.ts)复用[预算估算和压缩缓存](../../frontend/modules/knowledge/application/context.ts)，可核对结果或保存独立文档 | 复用范围限当前对话、员工、授权和相同输入。缓存限时，关闭对话清理。估算值不作为模型账单 |
| M54 企业记忆 | 独立索引、临时检索、知识引用、向量和关系检索、压缩、撤回及删除 | [list、index、temporary、search、extract、retire](../../frontend/modules/employees/application/business/resourceContext.ts)按[员工记忆存储](../../frontend/modules/knowledge/application/memoryStore.ts)处理，仅在确认后写入该员工的浏览器存储 | 命中仅传行号和分值等元数据。原文和压缩结果仅供本人核对。M38 全公司摘录和附件可临时召回，不写入索引。转交前重验来源和召回行。支持已有向量和同空间查询，未引入新的在线向量服务 |
| M55 插件中心 | 安装更新、重新授权、回退、隔离区、包导出、调用与结果转交 | [market、installed、install、rollback、status、clear、export、run](../../frontend/modules/employees/application/business/resourcePlugins.ts)调用[声明式插件中心](../../frontend/modules/tools/application/plugins.ts)。可停用、启用、撤权、卸载。员工分配沿用 capability_set | 运行限定本次选择，下载和 M56 工作流转交分别复验权限与现有版本。新版本不继承员工授权。插件清单不能注入脚本 |
| -1 调研交付 | 依据材料组装正式待审产物 | [produce](../../frontend/modules/employees/application/business/resourceResearch.ts)调用[调研交付](../../frontend/modules/knowledge/application/research.ts)。按目标、人员、人数估算、材料和共享记忆生成待审任务、M13 运行记录及 M18 文档和演示 | 走本机摘录路径，按原回执记录零次模型调用。真实模型协作可使用 work_assign。交稿保留待审状态 |

## 数据边界与恢复

- 目录和位置供助手选取。原文、下载内容、工具实际输出和会话票据留在本地执行路径。附件由本人选择，助手通过编号使用本次附件或当前公司的文档。独立文档与资料快照经明确核准生成，原件撤回不会连带删除副本。
- 网页快照限本次对话十分钟内最近六页。技能、插件和可转交的问答只保留同一对话近期结果，十分钟后拒绝使用。M96 的沙箱浏览仍经派工授权。未提供绕过登录、站点白名单、专用窗口权限或用演练结果替代服务回执的工具。
- 公司资料、技能和规则变更先进入草稿。M55 插件目录随公司提交，存储冲突时停止。M54 使用员工独立存储的原版本检查。外部访问、文件下载、专用窗口和模型调用需在确认后执行。连接中断时应先核对已有回执，避免重复提交。
- 没有新增持久化格式或依赖。回退先关闭浏览器会话、丢弃待确认提案，再恢复原工具目录和前端构建。已保存的资料、员工授权、外部请求和下载不随代码回退自动撤销。

## 验证

分别执行下列单模块命令，每次只运行一个文件。

- [知识、记忆、技能、插件与调研](../../tests/business-resources.test.mjs)使用 `npm run test:module -- tests/business-resources.test.mjs`，检查员工隔离、撤权、过期依据、提交前无写入、规则版本、摘录来源和待审文件。
- [静态及动态浏览](../../tests/business-browsing.test.mjs)使用 `npm run test:module -- tests/business-browsing.test.mjs`，检查越界网址、隐藏字段、表格导出、会话轮换、退出释放与专用窗口接收。

测试使用合成公司、内存存储和模拟网络回执。真实 MCP、向量服务、联网浏览、本人账号登录、浏览器文件保存及模型扣费仍取决于部署配置。整体证据见[公司助手验收](../acceptance/M101-M110.md)。
