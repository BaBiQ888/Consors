# M110 办公、交付和文件工具逐项检查

用户可以说“把这份表按第二列汇总，保存一份报告”或“查一下上次退稿影响了谁，给我一份不带正文的复盘”。公司助手通过 [业务目录](../../frontend/modules/employees/application/business/index.ts) 查询可用动作，根据当前版本和回执决定下一步。用户不用记编号、选面板或填写 JSON。下列名称供维护者追溯 `business_execute` 的实际调用。

| 工作台 | 原来仍需操作面板的部分 | 补入工具的动作和落点 | 授权与边界 |
| --- | --- | --- | --- |
| M18 专业办公 | 本地文件、表格计算、幻灯片、修订、批注及转交 | [list、read、history、import、copy、save、duplicate、replace、restore、comment、resolve、assign、meeting、knowledge、export](../../frontend/modules/employees/application/business/projectDocuments.ts) 复用办公版本库、派工、会议和知识库。[preview、rotate、print](../../frontend/modules/employees/application/business/projectMedia.ts) 处理选定附件或打印文字稿 | 导入提取可编辑内容，保留原件。文档按版本另存，批注独立处理。PDF 仅供系统预览，图片可旋转导出 PNG。打印、下载、派工前确认 |
| M26 工作复盘 | 查询、回看交付与沉淀经验 | [list、replay、detail、record、transfer、export](../../frontend/modules/employees/application/business/projectProcedures.ts) 调用交付回放和复盘规则 | 仅本地工作单或文章项目已验收版本可归档。转部门流程只保留步骤，包含意见的个人知识须明确员工 |
| M27 部门流程 | 新版清单、停用、绑定与自查 | [list、inspect、save、disable、attach、check](../../frontend/modules/employees/application/business/projectProcedures.ts) 写入流程版本与原工作单关联 | 仅能绑定符合原规则的同部门本地团队交付。停用保留原单版本和自查进度 |
| M50 持久工作区 | 文件、历史、汇总、派工、运行配置和产物 | [list、read、create、save、remove、erase、restore、summarize、download、assign、environment、program、run](../../frontend/modules/employees/application/business/fileWorkspace.ts) 调用现有工作区和隔离运行服务 | 列表仅返回元数据。可单独向本人显示正文或代码。写操作和派工复核公司、版本与内容。清空会删除历史。运行核准代码、输入、依赖版本和目标输出，只有预先指定的产物可入库 |
| M52 质量评估 | 来源核验、原句修复、独立复审与导出 | [review](../../frontend/modules/employees/application/business/projectQuality.ts) 调用原核查、修复及交付验证函数 | 可引用办公稿或附件，模型只获文件评估指标。复审需指定不同于原作者的员工，核准路线和预算。未通过不下载 |
| M56 可视化工作流 | 图校验、模板、执行、重试与转评测 | [list、plan、template、run](../../frontend/modules/employees/application/business/projectWorkflow.ts) 复用原模板存储和图执行器，允许办公稿、附件、已获转交权限的 M55 结果或本次原文。可直接用 M57 评分 | 本机规则图由助手按需求选用和配置。插件权限在执行时复查。仅同公司当前对话最近失败记录可重试，限五分钟，复核原文、连线和既有步骤 |
| M57 Agent 评测 | 单稿评分、策略和模型对照、脱敏导出 | [grade、compare](../../frontend/modules/employees/application/business/projectQuality.ts) 调用原评分、双策略和脱敏报告逻辑 | 文件按编号在本机读取。模型比较前核准原文、路由及调用上限，执行中复核预算与权限。报告不含原文 |
| M58 桌面操作 | 文件转换、写入、打开、定位与读取 | [convert、list、launch、read](../../frontend/modules/employees/application/business/fileDesktop.ts) 复用本机交付服务。TXT、DOCX、XLSX 可下载或写入本公司目录。读回正文为 M18 副本后可按编号转 M60、M63 或派工 | 写入和打开分开核准，使用短期单次票据。仅可打开当前对话最近写入的文件。目录及正文不随观察结果回给模型。通用桌面控制仍由原员工能力授权 |
| M63 项目排期 | 多项目、人员负荷、试算与依赖排期 | [list、estimate、create、select、update](../../frontend/modules/employees/application/business/projectPlanning.ts) 使用交付项目存档和排期函数，支持复制、引用办公稿或附件 | 交付排期与自主目标项目分别存档。预计工期不写入，实际排期核准原文、截止时间、责任人和依赖 |
| M64 并行执行 | 本地摘录及模型批次 | [inspect、run](../../frontend/modules/employees/application/business/projectPlanning.ts) 调用原批次执行器，写回各步骤状态、稿件与回执 | 按当前排期复查人员、版本、权限和并发。计费重试先核账。允许中止，失败保留已执行记录 |
| M65 版本审批 | 引用、版本差异、依赖失效、通过退回与修订 | [inspect、decide](../../frontend/modules/employees/application/business/projectPlanning.ts) 在隔离草稿调用原审批规则 | 可以单独向本人显示全文差异。对当前稿核准原文、正文、版本、意见或修订内容及下游影响。阻断前置未批准或依赖过期的交付 |
| M66 交付打包 | 子集打包、附来源、验包和导出记录 | [pack、verify](../../frontend/modules/employees/application/business/projectPlanning.ts) 本地生成并重新验证 ZIP，也可对照上传包和当前项目 | 所有任务通过后才能打包，默认不含完整来源。核准正文范围、版本与摘要，下载前复查审批并记入项目事件 |
| M67 项目回放 | 按事件定位、失效归因、指标导出 | [replay、export](../../frontend/modules/employees/application/business/projectPlanning.ts) 调用项目事件回放和统计报告 | 按位置回看最近二十个事件，可指定更早位置。下载仅含脱敏统计和相对时间 |

## 验收与回退

复验前按仓库说明准备依赖和后端构建产物。一次只运行一个模块，完成后再运行下一项。

- `npm run test:module -- tests/business-projects.test.mjs` 使用隔离公司和临时存储，检查版本冲突、复盘转流程、评分与修复、工作流模板冲突、排期执行、审批失效、ZIP 验证和打印授权。
- `npm run test:module -- tests/business-files.test.mjs` 用原工作区领域归档、受控运行回执及临时交付目录，检查权限、旧版本、产物范围与单次打开。打开程序由测试替身记录。
- `tests/business-resources.test.mjs` 另测插件撤权后的工作流转交。

这些检查不触发真实付费调用、Docker 作业、系统打印、浏览器下载或打开桌面应用。浏览器和操作系统决定最终下载、打印及打开结果。模板拖放、页面缩放、未保存的编辑器状态等展示操作保留为界面行为。工具处理版本化内容，未增加原格式无损排版、OCR 或任意宿主路径访问能力。

本次未增加持久化格式。回退时同步撤回目录注册和相应执行器，保留其他模块依赖的通用函数。已确认的版本、任务、交付记录和用户下载仍由原模块管理。
