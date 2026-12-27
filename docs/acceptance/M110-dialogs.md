# 334 项操作的对话验收

[使用公司助手](../guides/company-assistant.md) · [58 个入口的去向](../architecture/business-tools.md) · [分阶段验收](M101-M110.md)

本页是早期受控验收。实际配置的模型调用次数、工具返回和阻断原因另见[逐项线上记录](M110-online.md)。

本轮覆盖 57 个模块经 `business_execute` 暴露的 334 个不同操作。另一个模块 M37 沿用三个独立应用工具，不计入 334 项。M48 页面决策已退役，原有两项随之移除。计数单位为模块和动作名的组合，同一动作的不同参数只算一次。363 条不同的中文需求经过 458 次对话提交，分属 41 组用例，全部通过。包括 288 次模拟确认和 170 次直接返回。2026-12-27 为 M118 新增会议室、员工档案、外观、家具、公司改名和实际账单 7 个操作与 8 条需求，合计 371 条；前述提交与确认次数为 M110 原轮次统计，M118 起本公司内的操作直接办理，确认次数会减少。次数反映这组样例中的账号、权限及数据状态，无法推算任意需求需要确认几次。

## 能证明什么

1. **选工具**。将合成需求乱序，独立语言模型只根据需求和公开目录选模块与动作，在选择完成后对照预期，365 条匹配。分组交叉评阅，选择者未获得本组的用例和答案。这里给了完整目录，未考查线上模型能否自行决定何时查目录。
2. **填字段**。另一组模型收到已选操作的字段定义、需求和乱序合成素材。部分值带中文用途提示，动态编号用占位符。365 条的字段对应关系匹配。材料、日期、记录编号和示例值由环境提供，未验证从一句话独立提取或检索全部值。
3. **对话回放**。[测试专用决定](../../tests/goals-decisions.mjs)只存选择和字段顺序。测试在 [jsdom 中渲染实际公司助手](../../tests/goals-dialog.mjs)，输入需求并发送。同一组相关请求保留对话，关闭时销毁临时规划。浏览器通过测试桥接调用原规划器和隔离服务。[模型传输替身](../../tests/goals-fixture.mjs)按需重放查目录、选定模块、执行、结束这些步骤。真实适配器解析调用，真实业务代码处理当前值。在允许提交之前核对操作和参数，出现确认时只模拟“确认执行”。没有绕过授权的产品开关。
4. **结果核验**。每次都在最新回复里比对本轮工具观察生成的摘要、执行记录或接单提示。查询摘要截取观察的前 850 个字符。写入另核对实际记录，按业务再检查公司状态、服务数据库、文件字节、原工单或隔离宿主请求。接单只证明收到工单，下载只核对生成内容或请求。外部依赖见下表。

这是一组受控的组件到业务服务测试。未接通用户配置的线上模型，未评估自由生成的答复、线上成功率、所有参数组合或多个工具之间任意次的自主规划。未访问真实账号、扣款、投递或操作本人桌面。本轮没有运行全仓回归。

## 复验范围

运行 `npm run build` 后，表中每个文件分别用 `npm run test:module -- tests/文件名` 执行，一次只启动一个文件。要核对当轮覆盖，先用 `export CONSORS_TEST_TRACE="$(mktemp)"` 指向新的空文件，仅对表中八个文件和随后的覆盖检查启用。每次追加的是合成需求和回执类型，不含业务材料。每组须单独通过，失败后重新采集，不能把不同版本的片段合并为通过依据。

| 文件 | 组数 | 操作 | 需求 | 次数 | 确认 | 核对位置与替代范围 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| [goals-management.test.mjs](../../tests/goals-management.test.mjs) | 6 | 23 | 23 | 23 | 16 | 值班账本、协作单、会议、员工和财务。排队停止使用受控调度时钟，员工发言为合成内容 |
| [goals-execution.test.mjs](../../tests/goals-execution.test.mjs) | 5 | 23 | 25 | 25 | 14 | 临时模型配置重读、虚拟文件、会话内计划续办和轨迹。模型、容器使用受控响应 |
| [goals-workplace.test.mjs](../../tests/goals-workplace.test.mjs) | 3 | 17 | 17 | 17 | 10 | 后台工单、独立会话、撤权、通知和已读存储。消息来源、通知权限及模型响应受控 |
| [goals-org.test.mjs](../../tests/goals-org.test.mjs) | 10 | 114 | 140 | 232 | 140 | 独立公司、内存同步站、多账号、设备交接、组织和账单。拦截支付、外部链接和 Mac 请求 |
| [goals-projects.test.mjs](../../tests/goals-projects.test.mjs) | 6 | 50 | 50 | 53 | 34 | 文档版本、工作流、验收和交付包。拦截打印、画布和派工出口 |
| [goals-resources.test.mjs](../../tests/goals-resources.test.mjs) | 7 | 66 | 73 | 73 | 48 | 知识、记忆、技能与插件目录。网页、向量、MCP 和模型使用受控数据 |
| [goals-browsing.test.mjs](../../tests/goals-browsing.test.mjs) | 2 | 19 | 20 | 20 | 12 | 同源限制、票据、表格与下载。网页来自合成站点，浏览器宿主受控 |
| [goals-files.test.mjs](../../tests/goals-files.test.mjs) | 2 | 17 | 17 | 17 | 15 | 临时目录、版本恢复和下载字节。拦截启动应用与容器请求 |

然后执行 [覆盖检查](../../tests/goals-coverage.test.mjs) `npm run test:module -- tests/goals-coverage.test.mjs`。本轮两项通过，包含目录、字段和逐条页面回执。结束后执行 `unset CONSORS_TEST_TRACE`。没有轨迹时只做静态比对。

用 `node tests/goals-packet.mjs` 可导出不带期望操作的乱序问题与公开目录。重新评测应先封存独立选择，再对照测试。可用 `CONSORS_TEST_SELECTIONS` 指向本机 JSON 条目数组，格式与测试决定一致，每项为需求和一组模块号、动作名、字段名序列。字段顺序按 [slots](../../tests/goals-fixture.mjs) 对素材序号的散列排序。不得写入凭据或生产数据。该输入只在测试进程生效。

## 失败回执与回退

[回执测试](../../tests/goal-receipts.test.mjs)先复现四组误报。M33 拒绝旧版本或内容不匹配的设置回执。M42 区分空收件箱与刷新失败，已读状态无法保存、浏览器拒绝授权时明确告知。M44 运行失败保留失败轨迹，停止续办，不写入成功文档。另加同一句刷新需求先返回零条再返回两条的对照，共五项通过。

分别执行 `npm run test:module --` 加以下文件及可选筛选条件，覆盖本次改动直接涉及的原调用路径。

- `tests/goal-receipts.test.mjs` 通过 5 项，检查上述异常与动态读数。
- `tests/business-catalog.test.mjs` 通过 2 项，核对入口、工具目录和越权拒绝。
- `tests/business-execution.test.mjs` 通过 3 项，检查原执行器、状态隔离和作用范围。
- `tests/business-conversation.test.mjs` 通过 4 项，使用构建页面和内存服务，含模型试图提前宣告成功的情况。
- `tests/m42.test.mjs '离线双入口|老会话|拒绝通知|真实同步站|发行页'` 通过 5 项，双入口仅在完整模式检查，日常模式验证第二入口隐藏。

另执行 `npm run specs:sync`、`npm run architecture`、`npm run build`、`npm run check`、`npm run check:package` 和 `npm run test:module -- tests/architecture.test.mjs '模块索引'`，类型、架构、规格、模块索引及打包输入检查通过。未发布软件包。

未改变存档或服务协议。需要回退时停止新操作，核对已有回执后恢复上一版前端源码和同版构建页面。恢复旧版不能撤销已经执行的操作。

## 逐项记录

点击需求可查看该次输入、参数和业务断言。确认列为模拟确认次数与总执行次数。多个账号、不同状态和重复查询会增加次数。

| 序号 | 模块 | 操作 | 中文需求与测试 | 确认 / 总数 | 页面核对 |
| ---: | --- | --- | --- | ---: | --- |
| 1 | 独立 调研交付 | `produce` | [林夏带阿言和阿禾按五人核对网页的月价及限制，生成待审调研稿《新款说明》、文档与演示。](../../tests/goals-resources.test.mjs#L72) | 1 / 1 | 执行记录 |
| 2 | M12 自主经营 | `daily` | [今天公司晨报里有哪些员工和待办？](../../tests/goals-management.test.mjs#L31) | 0 / 1 | 查询结果 |
| 3 | M12 自主经营 | `export` | [请下载公司晨报和全员日报原稿。](../../tests/goals-management.test.mjs#L33) | 1 / 1 | 执行记录 |
| 4 | M12 自主经营 | `run` | [把刚建的早读定时计划现在立刻执行一次。](../../tests/goals-management.test.mjs#L41) | 1 / 1 | 执行记录 |
| 5 | M12 自主经营 | `digest` | [让阿言每天早上八点从工作动态摘录要点，计划叫早读。](../../tests/goals-management.test.mjs#L36) | 1 / 1 | 执行记录 |
| 6 | M13 团队协作 | `roster` | [谁能主持团队协作，林夏可以找哪些协作人？](../../tests/goals-management.test.mjs#L50) | 0 / 1 | 查询结果 |
| 7 | M13 团队协作 | `collaborate` | [请林夏主持团队协作，和阿言、阿禾用本地摘录整理这份材料的行动和风险。](../../tests/goals-management.test.mjs#L52) | 1 / 1 | 执行记录 |
| 8 | M13 团队协作 | `control` | [停止刚才林夏主持的团队协作单。](../../tests/goals-management.test.mjs#L57) | 1 / 1 | 执行记录 |
| 9 | M13 团队协作 | `rooms` | [列出会议室层有哪些项目会议室、谁在里面、各绑定了什么项目。](../../tests/goals-management.test.mjs#L59) | 0 / 1 | 查询结果 |
| 10 | M13 团队协作 | `room` | [新建一间叫策划室的会议室，桌椅摆成围坐。](../../tests/goals-management.test.mjs#L61)<br>[把林夏和阿言拉进策划室。](../../tests/goals-management.test.mjs#L62) | 0 / 2 | 执行记录 |
| 11 | M14 技能市场 | `list` | [列出本公司实际安装的技能及各自的授权员工。](../../tests/goals-resources.test.mjs#L238) | 0 / 1 | 查询结果 |
| 12 | M14 技能市场 | `parameters` | [这个新装的清单核查工具需要哪些参数，哪些是必填的？](../../tests/goals-resources.test.mjs#L232) | 0 / 1 | 查询结果 |
| 13 | M14 技能市场 | `receipts` | [查技能市场最近一次工具执行记录的员工和结果长度。](../../tests/goals-resources.test.mjs#L243) | 0 / 1 | 查询结果 |
| 14 | M14 技能市场 | `builtin` | [安装技能市场里的内置文档脱敏工具。](../../tests/goals-resources.test.mjs#L235) | 1 / 1 | 执行记录 |
| 15 | M14 技能市场 | `import` | [从这份技能说明文件导入校稿指令技能。](../../tests/goals-resources.test.mjs#L254)<br>[用修订的技能说明替换已安装的校稿指令。](../../tests/goals-resources.test.mjs#L255) | 2 / 2 | 执行记录 |
| 16 | M14 技能市场 | `catalog` | [技能市场配置了哪些工具连接器？](../../tests/goals-resources.test.mjs#L224)<br>[列出技能市场最近发现的 MCP 工具名称。](../../tests/goals-resources.test.mjs#L229) | 0 / 2 | 查询结果 |
| 17 | M14 技能市场 | `probe` | [请在技能市场探测本机清单检查的 MCP 连接器，拿到工具清单。](../../tests/goals-resources.test.mjs#L227) | 1 / 1 | 执行记录 |
| 18 | M14 技能市场 | `connect` | [安装刚探测到的清单检查连接器下的第一项工具。](../../tests/goals-resources.test.mjs#L231)<br>[从已配置连接器安装本机归档应用。](../../tests/goals-resources.test.mjs#L234) | 2 / 2 | 执行记录 |
| 19 | M14 技能市场 | `rollback` | [将校稿技能回退到更新前的版本并撤销原授权。](../../tests/goals-resources.test.mjs#L257) | 1 / 1 | 执行记录 |
| 20 | M14 技能市场 | `uninstall` | [卸载技能市场里的校稿指令。](../../tests/goals-resources.test.mjs#L259) | 1 / 1 | 执行记录 |
| 21 | M14 技能市场 | `grant` | [允许林夏使用本机归档工具。](../../tests/goals-resources.test.mjs#L236)<br>[把刚安装的脱敏技能单独授权给林夏。](../../tests/goals-resources.test.mjs#L237) | 2 / 2 | 执行记录 |
| 22 | M14 技能市场 | `export` | [把林夏最近一次脱敏技能输出另存为办公文档《脱敏结果》。](../../tests/goals-resources.test.mjs#L246) | 1 / 1 | 执行记录 |
| 23 | M14 技能市场 | `archive` | [通过林夏的归档工具将脱敏技能输出写入本机交付目录，标题为《核对稿》。](../../tests/goals-resources.test.mjs#L248) | 1 / 1 | 执行记录 |
| 24 | M14 技能市场 | `run` | [让林夏用已授权的内置脱敏技能处理邮箱 hello@example.org。](../../tests/goals-resources.test.mjs#L240) | 1 / 1 | 执行记录 |
| 25 | M15 企业知识库 | `list` | [查本机企业知识库里的《新款说明》和谁有权限阅读。](../../tests/goals-resources.test.mjs#L104) | 0 / 1 | 查询结果 |
| 26 | M15 企业知识库 | `sources` | [检查哪些现有任务稿件可收录到本地知识库。](../../tests/goals-resources.test.mjs#L78) | 0 / 1 | 查询结果 |
| 27 | M15 企业知识库 | `collect` | [把第一份任务稿以《决策依据》为名收录为全公司可读的知识库快照。](../../tests/goals-resources.test.mjs#L80) | 1 / 1 | 执行记录 |
| 28 | M15 企业知识库 | `add` | [把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。](../../tests/goals-resources.test.mjs#L101) | 1 / 1 | 执行记录 |
| 29 | M15 企业知识库 | `revise` | [修订本机知识库《新款说明》为自签收之日起七天可退货，沿用读者范围。](../../tests/goals-resources.test.mjs#L127) | 1 / 1 | 执行记录 |
| 30 | M15 企业知识库 | `grant` | [将本机知识库的《新款说明》授权给全公司阅读。](../../tests/goals-resources.test.mjs#L107) | 1 / 1 | 执行记录 |
| 31 | M15 企业知识库 | `retire` | [永久删除知识库里已停用的旧版《新款说明》。](../../tests/goals-resources.test.mjs#L132) | 1 / 1 | 执行记录 |
| 32 | M15 企业知识库 | `search` | [林夏在本机知识库查退货一词能命中哪些原文位置？](../../tests/goals-resources.test.mjs#L109) | 0 / 1 | 查询结果 |
| 33 | M15 企业知识库 | `excerpts` | [将这次本机知识问答和第一条引文整理成文档《退货问答》。](../../tests/goals-resources.test.mjs#L114) | 1 / 1 | 执行记录 |
| 34 | M15 企业知识库 | `answer` | [请林夏的模型根据本机知识库第一条退货依据回答问题并标注出处。](../../tests/goals-resources.test.mjs#L112) | 1 / 1 | 执行记录 |
| 35 | M16 智能会议 | `comment` | [在复盘会的交付时间议题里补一句我的意见，截止日期提前到周四。](../../tests/goals-management.test.mjs#L91) | 1 / 1 | 执行记录 |
| 36 | M16 智能会议 | `speak` | [请小林在复盘会的交付时间议题上作一次提案发言。](../../tests/goals-management.test.mjs#L98) | 1 / 1 | 执行记录 |
| 37 | M16 智能会议 | `assign` | [复盘会决定周四复核，把交付时间的决议作为执行清单交给小林。](../../tests/goals-management.test.mjs#L100) | 1 / 1 | 执行记录 |
| 38 | M16 智能会议 | `minutes` | [下载复盘会的原始会议纪要。](../../tests/goals-management.test.mjs#L103) | 1 / 1 | 执行记录 |
| 39 | M16 智能会议 | `remove` | [删除复盘会，已经交办的工作继续保留。](../../tests/goals-management.test.mjs#L105) | 1 / 1 | 执行记录 |
| 40 | M17 人才管理 | `interview` | [看看候选人的面试回答，让他们根据材料试岗整理延期风险。](../../tests/goals-management.test.mjs#L113) | 0 / 1 | 查询结果 |
| 41 | M17 人才管理 | `onboard` | [把面试候选人初晴录用为内容部策划，面试评分给四分。](../../tests/goals-management.test.mjs#L115) | 1 / 1 | 执行记录 |
| 42 | M17 人才管理 | `career` | [查询初晴的职级、成长记录和可用课程。](../../tests/goals-management.test.mjs#L119) | 0 / 1 | 查询结果 |
| 43 | M17 人才管理 | `train` | [培训初晴，让她采用分析型工作风格。](../../tests/goals-management.test.mjs#L120) | 0 / 1 | 执行记录 |
| 44 | M17 人才管理 | `promote` | [给初晴晋升一个职级。](../../tests/goals-management.test.mjs#L121) | 1 / 1 | 执行记录 |
| 45 | M17 人才管理 | `profile` | [把初晴改名为初雪。](../../tests/goals-management.test.mjs#L126) | 0 / 1 | 执行记录 |
| 46 | M18 专业办公 | `preview` | [直接在浏览器里预览我上传的 PDF 手册，不用导入。](../../tests/goals-projects.test.mjs#L109) | 1 / 1 | 执行记录 |
| 47 | M18 专业办公 | `rotate` | [将上传的办公图片顺时针旋转九十度，下载一份新图片。](../../tests/goals-projects.test.mjs#L133) | 1 / 1 | 执行记录 |
| 48 | M18 专业办公 | `print` | [请将办公文件《任务留档》第一稿送到系统打印对话框。](../../tests/goals-projects.test.mjs#L90) | 1 / 1 | 执行记录 |
| 49 | M18 专业办公 | `duplicate` | [把办公文件《报价》第一稿另存为独立副本《初始报价》，不要复制批注。](../../tests/goals-projects.test.mjs#L39) | 1 / 1 | 执行记录 |
| 50 | M18 专业办公 | `assign` | [把办公文档《报价》第一稿交给小满，让她核对原报价。](../../tests/goals-projects.test.mjs#L45) | 1 / 1 | 接单编号 |
| 51 | M18 专业办公 | `list` | [列出专业办公里已有的文件和能复制进来的工作单材料。](../../tests/goals-projects.test.mjs#L74) | 0 / 1 | 查询结果 |
| 52 | M18 专业办公 | `read` | [请只在对话里给我看办公文档《报价》第一稿和这版批注。](../../tests/goals-projects.test.mjs#L26) | 1 / 1 | 执行记录 |
| 53 | M18 专业办公 | `history` | [查一下办公文档《报价》有哪些历史版本，批注解决了吗？](../../tests/goals-projects.test.mjs#L36) | 0 / 1 | 查询结果 |
| 54 | M18 专业办公 | `import` | [把我附上的报价文本导入公司专业办公，保留可编辑版本。](../../tests/goals-projects.test.mjs#L16) | 1 / 1 | 执行记录 |
| 55 | M18 专业办公 | `copy` | [把这份已完成的本地工作单材料复制成新办公文件《任务留档》。](../../tests/goals-projects.test.mjs#L78) | 1 / 1 | 执行记录 |
| 56 | M18 专业办公 | `save` | [新建办公表格《账目》，金额这一列依次填 12、8，最后一格用公式求和。](../../tests/goals-projects.test.mjs#L60) | 0 / 1 | 执行记录 |
| 57 | M18 专业办公 | `replace` | [把办公文件《报价》第一稿里的 36 全部替换成 28。](../../tests/goals-projects.test.mjs#L30) | 1 / 1 | 执行记录 |
| 58 | M18 专业办公 | `restore` | [请将《报价》的第一稿恢复为当前办公文件的新版本，保留第二稿。](../../tests/goals-projects.test.mjs#L34) | 1 / 1 | 执行记录 |
| 59 | M18 专业办公 | `comment` | [在办公文档《报价》第一稿给小满批注“核对金额”。](../../tests/goals-projects.test.mjs#L21) | 1 / 1 | 执行记录 |
| 60 | M18 专业办公 | `resolve` | [《报价》里给小满的金额批注已处理，请标记解决。](../../tests/goals-projects.test.mjs#L32) | 1 / 1 | 执行记录 |
| 61 | M18 专业办公 | `meeting` | [把《报价》最新办公稿带入新会议“定价会”，请小满和林夏讨论“最终金额”。](../../tests/goals-projects.test.mjs#L55) | 1 / 1 | 执行记录 |
| 62 | M18 专业办公 | `knowledge` | [把办公文件《报价》第一稿收录进本机知识库，只授权小满。](../../tests/goals-projects.test.mjs#L51) | 1 / 1 | 执行记录 |
| 63 | M18 专业办公 | `export` | [导出《账目》第一版为带计算结果的 Markdown 文件。](../../tests/goals-projects.test.mjs#L64) | 1 / 1 | 执行记录 |
| 64 | M19 经营分析 | `summary` | [汇总公司经营表现并列出能关联收支的工作。](../../tests/goals-management.test.mjs#L134) | 0 / 1 | 查询结果 |
| 65 | M19 经营分析 | `link` | [把今天的三点二五美元设计费支出关联到这项在办任务。](../../tests/goals-management.test.mjs#L136) | 1 / 1 | 执行记录 |
| 66 | M19 经营分析 | `export` | [把全部经营分析报告导出为表格。](../../tests/goals-management.test.mjs#L140) | 1 / 1 | 执行记录 |
| 67 | M19 经营分析 | `bill` | [给刚结束的那次核对登记实际账单，服务商收了零点零一二美元。](../../tests/goals-management.test.mjs#L146) | 1 / 1 | 执行记录 |
| 68 | M20 员工生活 | `calendar` | [查查林夏今天的生活日历和同事关系](../../tests/goals-org.test.mjs#L16) | 0 / 1 | 查询结果 |
| 69 | M20 员工生活 | `preferences` | [把林夏生日改成二月二十九日，生活偏好选安静](../../tests/goals-org.test.mjs#L15) | 1 / 1 | 执行记录 |
| 70 | M20 员工生活 | `interact` | [让小满在林夏今天最后一项日常活动中给她留个便条](../../tests/goals-org.test.mjs#L18) | 0 / 1 | 执行记录 |
| 71 | M20 员工生活 | `look` | [把林夏的发型换成卷发，再戴上圆框眼镜。](../../tests/goals-org.test.mjs#L21) | 0 / 1 | 执行记录 |
| 72 | M21 公司扩张 | `list` | [查一下办公楼层、房间用途和来访名单](../../tests/goals-org.test.mjs#L31) | 0 / 1 | 查询结果 |
| 73 | M21 公司扩张 | `add` | [公司再启用一层楼，取名研习部](../../tests/goals-org.test.mjs#L24) | 1 / 1 | 执行记录 |
| 74 | M21 公司扩张 | `rename` | [把二楼改名为进修中心](../../tests/goals-org.test.mjs#L27) | 1 / 1 | 执行记录 |
| 75 | M21 公司扩张 | `decorate` | [把二楼装修成潮汐主题](../../tests/goals-org.test.mjs#L28) | 0 / 1 | 执行记录 |
| 76 | M21 公司扩张 | `fit` | [二楼的第四间房改成培训室](../../tests/goals-org.test.mjs#L29) | 1 / 1 | 执行记录 |
| 77 | M21 公司扩张 | `remove` | [二楼没有访客了，请关闭这一层](../../tests/goals-org.test.mjs#L49) | 1 / 1 | 执行记录 |
| 78 | M21 公司扩张 | `visit` | [给林夏登记到访二楼第四间培训室](../../tests/goals-org.test.mjs#L30)<br>[让林夏到二楼图书馆登记来访](../../tests/goals-org.test.mjs#L39)<br>[登记林夏到访二楼机房](../../tests/goals-org.test.mjs#L44) | 0 / 3 | 执行记录 |
| 79 | M21 公司扩张 | `leave` | [结束林夏这次楼上培训室的来访](../../tests/goals-org.test.mjs#L37)<br>[结束林夏的图书馆来访](../../tests/goals-org.test.mjs#L43)<br>[把林夏的机房来访登记为已结束](../../tests/goals-org.test.mjs#L48) | 0 / 3 | 执行记录 |
| 80 | M21 公司扩张 | `train` | [让正在培训室的林夏参加分析型工作风格训练](../../tests/goals-org.test.mjs#L35) | 1 / 1 | 执行记录 |
| 81 | M21 公司扩张 | `search` | [让来访的林夏在图书馆查阅退款规定](../../tests/goals-org.test.mjs#L40) | 1 / 1 | 执行记录 |
| 82 | M21 公司扩张 | `tools` | [在机房帮来访的林夏核对当前能用的工具和模型](../../tests/goals-org.test.mjs#L45) | 0 / 1 | 查询结果 |
| 83 | M21 公司扩张 | `furniture` | [在大厅添置两盆绿植。](../../tests/goals-org.test.mjs#L52) | 0 / 1 | 执行记录 |
| 84 | M22 云端同步 | `handoffs` | [列出可跨设备交接的原单和本账号已分享的工单](../../tests/goals-org.test.mjs#L387) | 0 / 3 | 查询结果 |
| 85 | M22 云端同步 | `share` | [把开放日预约工单分享给我在同步站登录的其他设备](../../tests/goals-org.test.mjs#L391) | 1 / 1 | 执行记录 |
| 86 | M22 云端同步 | `unshare` | [撤销开放日原单的设备交接授权，保留原单](../../tests/goals-org.test.mjs#L405) | 1 / 1 | 执行记录 |
| 87 | M22 云端同步 | `handoff` | [查看已分享的跨设备预约交接单的当前进展和结果](../../tests/goals-org.test.mjs#L403) | 1 / 1 | 执行记录 |
| 88 | M22 云端同步 | `evidence` | [给跨设备交接的预约单补料，开放日定在周三](../../tests/goals-org.test.mjs#L393) | 1 / 1 | 执行记录 |
| 89 | M22 云端同步 | `approve` | [批准交接单上这一次预约工具调用](../../tests/goals-org.test.mjs#L399) | 1 / 1 | 执行记录 |
| 90 | M22 云端同步 | `status` | [查一下同步站是否可用、当前有无登录](../../tests/goals-org.test.mjs#L146) | 0 / 1 | 查询结果 |
| 91 | M22 云端同步 | `station` | [让我核验这个同步站的连接码](../../tests/goals-org.test.mjs#L148) | 1 / 1 | 执行记录 |
| 92 | M22 云端同步 | `register` | [用授权栏的凭据在同步站注册账号，设备名为甲机](../../tests/goals-org.test.mjs#L150)<br>[用凭据栏新建一个同步站账号](../../tests/goals-org.test.mjs#L203)<br>[在同步站给授权栏里的账号完成注册和登录](../../tests/goals-org.test.mjs#L227)<br>[按授权资料注册并登录同步站](../../tests/goals-org.test.mjs#L344)<br>[在同步站注册本次设备交接使用的账号](../../tests/goals-org.test.mjs#L386) | 6 / 6 | 执行记录 |
| 93 | M22 云端同步 | `login` | [用已授权的账号登录同步站，设备名为一号机](../../tests/goals-org.test.mjs#L153)<br>[用授权栏指定的另一账号登录同步站](../../tests/goals-org.test.mjs#L231) | 15 / 15 | 执行记录 |
| 94 | M22 云端同步 | `logout` | [退出当前同步站账号](../../tests/goals-org.test.mjs#L152)<br>[注销这台电脑上的同步站登录会话](../../tests/goals-org.test.mjs#L186)<br>[退出云端同步账号](../../tests/goals-org.test.mjs#L218)<br>[请退出当前云端账号](../../tests/goals-org.test.mjs#L229)<br>[从同步站退出本次登录](../../tests/goals-org.test.mjs#L285)<br>[退出同步站的登录账号](../../tests/goals-org.test.mjs#L339)<br>[退出这个同步账号](../../tests/goals-org.test.mjs#L381)<br>[登出设备交接使用的同步站账号](../../tests/goals-org.test.mjs#L408) | 21 / 21 | 执行记录 |
| 95 | M22 云端同步 | `devices` | [帮我检查哪些设备登录了这个同步账号](../../tests/goals-org.test.mjs#L155) | 0 / 1 | 查询结果 |
| 96 | M22 云端同步 | `disconnect` | [撤销备用机在同步站的登录](../../tests/goals-org.test.mjs#L158) | 1 / 1 | 执行记录 |
| 97 | M22 云端同步 | `list` | [列出我的同步站公司快照目录](../../tests/goals-org.test.mjs#L162) | 0 / 1 | 查询结果 |
| 98 | M22 云端同步 | `history` | [查合成组织在同步站的历史快照版本](../../tests/goals-org.test.mjs#L179) | 0 / 1 | 查询结果 |
| 99 | M22 云端同步 | `export` | [下载一份当前公司的脱敏同步副本](../../tests/goals-org.test.mjs#L171) | 1 / 1 | 执行记录 |
| 100 | M22 云端同步 | `push` | [把当前公司资料作为快照上传到本人的云端同步站](../../tests/goals-org.test.mjs#L161) | 1 / 1 | 执行记录 |
| 101 | M22 云端同步 | `pull` | [从同步站拉取合成组织的历史第一版作为本机副本](../../tests/goals-org.test.mjs#L184) | 1 / 1 | 执行记录 |
| 102 | M22 云端同步 | `merge` | [把云端比本机更新的公司快照合并到独立副本中](../../tests/goals-org.test.mjs#L182) | 1 / 1 | 执行记录 |
| 103 | M22 云端同步 | `inspect` | [查看第一版云端快照的巡检状态](../../tests/goals-org.test.mjs#L169) | 0 / 1 | 查询结果 |
| 104 | M22 云端同步 | `queue` | [为合成组织的第一版云端快照安排一分钟后巡检](../../tests/goals-org.test.mjs#L166) | 1 / 1 | 执行记录 |
| 105 | M22 云端同步 | `cancel` | [取消刚安排的云端快照巡检](../../tests/goals-org.test.mjs#L168) | 1 / 1 | 执行记录 |
| 106 | M23 公司间协作 | `list` | [列出本公司的日期核查合同及其报价](../../tests/goals-org.test.mjs#L91) | 0 / 1 | 查询结果 |
| 107 | M23 公司间协作 | `post` | [给合作公司文社发一份试约稿需求，约一篇预告](../../tests/goals-org.test.mjs#L83)<br>[向文社发布一条日期核查的公司间协作需求](../../tests/goals-org.test.mjs#L86) | 2 / 2 | 执行记录 |
| 108 | M23 公司间协作 | `quote` | [作为承接方给日期核查合同报价十二美元，周三交稿](../../tests/goals-org.test.mjs#L89) | 1 / 1 | 执行记录 |
| 109 | M23 公司间协作 | `sign` | [接受文社的报价，签下日期核查合同](../../tests/goals-org.test.mjs#L93) | 1 / 1 | 执行记录 |
| 110 | M23 公司间协作 | `close` | [撤回发给文社尚未签约的试约稿需求](../../tests/goals-org.test.mjs#L84) | 1 / 1 | 执行记录 |
| 111 | M23 公司间协作 | `grant` | [把排期资料临时授权给日期核查合同的承接方五分钟](../../tests/goals-org.test.mjs#L95)<br>[为日期核查合同重新授予五分钟的排期摘录权](../../tests/goals-org.test.mjs#L99) | 2 / 2 | 执行记录 |
| 112 | M23 公司间协作 | `revoke` | [撤销文社这份合同的临时资料权限](../../tests/goals-org.test.mjs#L97) | 1 / 1 | 执行记录 |
| 113 | M23 公司间协作 | `extract` | [请承接方第一位员工临时摘录委托方授权的排期资料，先别交稿](../../tests/goals-org.test.mjs#L102) | 1 / 1 | 执行记录 |
| 114 | M23 公司间协作 | `deliver` | [给日期核查合同交自撰第二稿，内容是文社出品，本周三下午五点交稿。](../../tests/goals-org.test.mjs#L110) | 1 / 1 | 执行记录 |
| 115 | M23 公司间协作 | `deliverExtract` | [由承接方第一位员工按合同授权的排期内容摘录并提交第一稿](../../tests/goals-org.test.mjs#L105) | 1 / 1 | 执行记录 |
| 116 | M23 公司间协作 | `review` | [退回日期核查合同的第一稿，要求补上署名](../../tests/goals-org.test.mjs#L107)<br>[我方验收通过日期核查合同的第二稿](../../tests/goals-org.test.mjs#L112) | 2 / 2 | 执行记录 |
| 117 | M23 公司间协作 | `transfer` | [把日期核查合同已验收的第二稿转成办公文档](../../tests/goals-org.test.mjs#L116) | 1 / 1 | 执行记录 |
| 118 | M23 公司间协作 | `download` | [下载日期核查的公司间合同，包括历次交稿和退回意见](../../tests/goals-org.test.mjs#L118) | 1 / 1 | 执行记录 |
| 119 | M24 员工与技能 | `list` | [列出商店里的候选员工与技能模板，顺便看看空工位](../../tests/goals-org.test.mjs#L61) | 0 / 1 | 查询结果 |
| 120 | M24 员工与技能 | `hire` | [按商店里鹿遥的品牌策划员工模板录用小叶](../../tests/goals-org.test.mjs#L65) | 1 / 1 | 执行记录 |
| 121 | M24 员工与技能 | `install` | [安装商店里的需求澄清单技能模板，暂时不授权](../../tests/goals-org.test.mjs#L63) | 1 / 1 | 执行记录 |
| 122 | M25 行业模板 | `list` | [展示可以用来开公司的行业模板和首单示例](../../tests/goals-org.test.mjs#L67) | 0 / 1 | 查询结果 |
| 123 | M25 行业模板 | `switch` | [把当前本机公司切换到青禾](../../tests/goals-org.test.mjs#L73) | 1 / 1 | 执行记录 |
| 124 | M25 行业模板 | `rename` | [把公司名称改成晨光工作室。](../../tests/goals-org.test.mjs#L54) | 0 / 1 | 执行记录 |
| 125 | M25 行业模板 | `create` | [按软件行业模板新建一家名叫青禾的本机公司](../../tests/goals-org.test.mjs#L69)<br>[用内容行业模板另开一家本机公司，叫文社](../../tests/goals-org.test.mjs#L79) | 2 / 2 | 执行记录 |
| 126 | M26 工作复盘 | `list` | [查一下哪些本地工作单和文章项目已有交付可做复盘。](../../tests/goals-projects.test.mjs#L143) | 0 / 1 | 查询结果 |
| 127 | M26 工作复盘 | `replay` | [复盘刚才那份已验收工作单，回看分工和每一次版本变化。](../../tests/goals-projects.test.mjs#L148) | 0 / 1 | 查询结果 |
| 128 | M26 工作复盘 | `detail` | [把工作单复盘里第一件事的原始依据和正文单独展示给我。](../../tests/goals-projects.test.mjs#L151) | 1 / 1 | 执行记录 |
| 129 | M26 工作复盘 | `record` | [保存这份已验收工作单的复盘，命名为质检流程。下次先核对来源再核对合计，交稿前查清客户引语授权。](../../tests/goals-projects.test.mjs#L158) | 1 / 1 | 执行记录 |
| 130 | M26 工作复盘 | `transfer` | [把质检流程复盘里的验收步骤转成所属部门的流程，不要带改进意见。](../../tests/goals-projects.test.mjs#L165) | 1 / 1 | 执行记录 |
| 131 | M26 工作复盘 | `export` | [把质检流程这份工作复盘下载给我，带上改进意见和验收清单。](../../tests/goals-projects.test.mjs#L163) | 1 / 1 | 执行记录 |
| 132 | M27 部门流程 | `list` | [帮我查查内容部有哪些流程，包含已经停用的。](../../tests/goals-projects.test.mjs#L170) | 0 / 1 | 查询结果 |
| 133 | M27 部门流程 | `inspect` | [查质检流程第一版的步骤，以及关联工作单的自查进度。](../../tests/goals-projects.test.mjs#L175) | 0 / 1 | 查询结果 |
| 134 | M27 部门流程 | `save` | [修订部门的质检流程，在原来两项后增加核对日期并保存新版。](../../tests/goals-projects.test.mjs#L178) | 1 / 1 | 执行记录 |
| 135 | M27 部门流程 | `disable` | [停用第二版质检流程，原先的自查记录要保留。](../../tests/goals-projects.test.mjs#L182) | 1 / 1 | 执行记录 |
| 136 | M27 部门流程 | `attach` | [把质检流程的第一版绑定到刚才那份团队交付工作单上。](../../tests/goals-projects.test.mjs#L172) | 1 / 1 | 执行记录 |
| 137 | M27 部门流程 | `check` | [将这份工作单自查清单的第二项勾为完成。](../../tests/goals-projects.test.mjs#L174) | 1 / 1 | 执行记录 |
| 138 | M30 模型验收 | `inspect` | [查看林夏的模型验收、可用额度和调用记录。](../../tests/goals-execution.test.mjs#L49) | 0 / 1 | 查询结果 |
| 139 | M30 模型验收 | `export` | [把林夏最近十笔模型调用的脱敏回执下载下来。](../../tests/goals-execution.test.mjs#L51) | 1 / 1 | 执行记录 |
| 140 | M30 模型验收 | `test` | [请为林夏执行一次模型验收，用通知写稿的固定样例。](../../tests/goals-execution.test.mjs#L45) | 1 / 1 | 执行记录 |
| 141 | M33 模型中心 | `routes` | [估算输入一千、输出两千个词元的调用费用并推荐模型。](../../tests/goals-execution.test.mjs#L80) | 0 / 1 | 查询结果 |
| 142 | M33 模型中心 | `connections` | [列出本机能管理的模型连接、协议和单价。](../../tests/goals-execution.test.mjs#L71) | 0 / 1 | 查询结果 |
| 143 | M33 模型中心 | `update` | [把已有演示模型的输入和输出报价改成每百万一美元和三美元。](../../tests/goals-execution.test.mjs#L74) | 1 / 1 | 执行记录 |
| 144 | M33 模型中心 | `connect` | [为本机新增演示模型连接，用我授权栏里的密钥连接示例代理的默认模型。](../../tests/goals-execution.test.mjs#L68) | 1 / 1 | 执行记录 |
| 145 | M34 长期记忆 | `search` | [替林夏检索长期记忆里和退货相关的记录。](../../tests/goals-resources.test.mjs#L155) | 0 / 1 | 查询结果 |
| 146 | M34 长期记忆 | `ledger` | [看林夏的长期记忆台账，包括停用和过期的条目。](../../tests/goals-resources.test.mjs#L163) | 0 / 1 | 查询结果 |
| 147 | M34 长期记忆 | `read` | [仅向我展示林夏刚保存的长期记忆《新款说明》的全文。](../../tests/goals-resources.test.mjs#L157) | 1 / 1 | 执行记录 |
| 148 | M34 长期记忆 | `candidates` | [从林夏已验收的工作里提取可保存为长期记忆的候选。](../../tests/goals-resources.test.mjs#L141) | 0 / 1 | 查询结果 |
| 149 | M34 长期记忆 | `accept` | [采纳首条候选为林夏本人的长期记忆，保留三十天。](../../tests/goals-resources.test.mjs#L142) | 1 / 1 | 执行记录 |
| 150 | M34 长期记忆 | `ignore` | [忽略林夏第一条长期记忆候选，不要保存内容。](../../tests/goals-resources.test.mjs#L148) | 1 / 1 | 执行记录 |
| 151 | M34 长期记忆 | `save` | [将新款说明写入林夏的长期记忆，共享给全公司并保留九十天。](../../tests/goals-resources.test.mjs#L151) | 1 / 1 | 执行记录 |
| 152 | M34 长期记忆 | `retire` | [停用林夏的长期记忆《新款说明》，保留停用记录。](../../tests/goals-resources.test.mjs#L162) | 1 / 1 | 执行记录 |
| 153 | M34 长期记忆 | `extract` | [把林夏共享的长期记忆《新款说明》摘录成独立文档《售后须知》。](../../tests/goals-resources.test.mjs#L160) | 1 / 1 | 执行记录 |
| 154 | M35 自主调度 | `priorities` | [把自主调度待办按紧急程度排个序。](../../tests/goals-management.test.mjs#L70) | 0 / 1 | 查询结果 |
| 155 | M35 自主调度 | `watch` | [让林夏每天九点巡检一次值班异常。](../../tests/goals-management.test.mjs#L72) | 1 / 1 | 执行记录 |
| 156 | M35 自主调度 | `schedule` | [按这份资料给林夏安排一单本部门的本地摘录调度，列出行动、要点和风险。](../../tests/goals-management.test.mjs#L74) | 1 / 1 | 执行记录 |
| 157 | M36 网页调研 | `sites` | [这次网页调研允许参考哪些公开站点？](../../tests/goals-resources.test.mjs#L60) | 0 / 1 | 查询结果 |
| 158 | M36 网页调研 | `read` | [网页调研先读取产品页 https://catalog.example.org/info](../../tests/goals-resources.test.mjs#L61) | 1 / 1 | 执行记录 |
| 159 | M36 网页调研 | `history` | [调研最近十分钟读了哪些页面？](../../tests/goals-resources.test.mjs#L63)<br>[列出本次调研已授权的页面快照。](../../tests/goals-resources.test.mjs#L69)<br>[调研页面访问记录里还剩什么？](../../tests/goals-resources.test.mjs#L86) | 0 / 3 | 查询结果 |
| 160 | M36 网页调研 | `links` | [列出调研资料页上的链接标题，先不要访问。](../../tests/goals-resources.test.mjs#L64) | 0 / 1 | 查询结果 |
| 161 | M36 网页调研 | `follow` | [继续这次网页调研，沿着团队报价表链接读取价格。](../../tests/goals-resources.test.mjs#L66) | 1 / 1 | 执行记录 |
| 162 | M36 网页调研 | `collect` | [把调研报价页第一行摘录为带网页来源的办公文档《报价》。](../../tests/goals-resources.test.mjs#L70) | 1 / 1 | 执行记录 |
| 163 | M36 网页调研 | `clear` | [清空本次网页调研留下的页面快照。](../../tests/goals-resources.test.mjs#L84) | 1 / 1 | 执行记录 |
| 164 | M38 混合检索 | `search` | [按刚才的向量排序查看林夏的退货混合检索命中项。](../../tests/goals-resources.test.mjs#L121) | 0 / 1 | 查询结果 |
| 165 | M38 混合检索 | `extract` | [把混合检索排名第一的退货结果摘引到《售后条款》。](../../tests/goals-resources.test.mjs#L123) | 1 / 1 | 执行记录 |
| 166 | M38 混合检索 | `embed` | [在混合检索中用本机向量服务为林夏的退货问题排序。](../../tests/goals-resources.test.mjs#L118) | 1 / 1 | 执行记录 |
| 167 | M39 代码沙箱 | `syntax` | [本地虚拟文件沙箱有哪些语言指令、步数限制和汇总示例？](../../tests/goals-execution.test.mjs#L88) | 0 / 1 | 查询结果 |
| 168 | M39 代码沙箱 | `draft` | [请林夏先起草本地虚拟文件沙箱的汇总程序，不运行。](../../tests/goals-execution.test.mjs#L91) | 1 / 1 | 执行记录 |
| 169 | M39 代码沙箱 | `run` | [让林夏把刚起草的程序在虚拟文件沙箱实际运行，把输出保存为摘要。](../../tests/goals-execution.test.mjs#L93) | 1 / 1 | 执行记录 |
| 170 | M40 云端任务 | `list` | [查询云端任务列表和开放日工作的状态](../../tests/goals-org.test.mjs#L205) | 0 / 1 | 查询结果 |
| 171 | M40 云端任务 | `create` | [把开放日摘录放到云端任务队列，一小时后开始](../../tests/goals-org.test.mjs#L204)<br>[立即让云端任务摘录开放日资料，林夏负责周三下午的开放日接待。](../../tests/goals-org.test.mjs#L211) | 2 / 2 | 执行记录 |
| 172 | M40 云端任务 | `document` | [把已完成的开放日云端任务稿另存为本公司办公文档](../../tests/goals-org.test.mjs#L213) | 1 / 1 | 执行记录 |
| 173 | M40 云端任务 | `stop` | [停止尚未运行的开放日云任务](../../tests/goals-org.test.mjs#L207) | 1 / 1 | 执行记录 |
| 174 | M40 云端任务 | `delete` | [从云端任务记录里删除已停止的开放日工作](../../tests/goals-org.test.mjs#L209) | 1 / 1 | 执行记录 |
| 175 | M40 云端任务 | `download` | [下载开放日云任务交付的原稿](../../tests/goals-org.test.mjs#L216) | 1 / 1 | 执行记录 |
| 176 | M41 多人协作 | `list` | [查当前账号的多人协作单和协作邀请](../../tests/goals-org.test.mjs#L239) | 0 / 5 | 查询结果 |
| 177 | M41 多人协作 | `inspect` | [查看开放日协作单的版本、稿次和当前成员](../../tests/goals-org.test.mjs#L241)<br>[给我看开放日协作单的讨论记录](../../tests/goals-org.test.mjs#L262) | 1 / 23 | 查询结果、执行记录 |
| 178 | M41 多人协作 | `create` | [发起多人协作工作单，主题是开放日，整理林夏周三下午的接待安排](../../tests/goals-org.test.mjs#L238) | 1 / 1 | 执行记录 |
| 179 | M41 多人协作 | `join` | [接受新的开放日协作单编辑邀请](../../tests/goals-org.test.mjs#L257) | 1 / 1 | 执行记录 |
| 180 | M41 多人协作 | `decline` | [拒绝收到的开放日工作单协作邀请](../../tests/goals-org.test.mjs#L252) | 1 / 1 | 执行记录 |
| 181 | M41 多人协作 | `invite` | [邀请沙盒乙作为编辑加入开放日多人协作单](../../tests/goals-org.test.mjs#L244) | 3 / 3 | 执行记录 |
| 182 | M41 多人协作 | `cancelInvite` | [撤销刚发给沙盒乙的开放日协作单邀请](../../tests/goals-org.test.mjs#L248) | 1 / 1 | 执行记录 |
| 183 | M41 多人协作 | `revoke` | [移除开放日协作单的成员沙盒乙](../../tests/goals-org.test.mjs#L281) | 1 / 1 | 执行记录 |
| 184 | M41 多人协作 | `assign` | [把开放日协作单指派给编辑沙盒乙](../../tests/goals-org.test.mjs#L260) | 1 / 1 | 执行记录 |
| 185 | M41 多人协作 | `comment` | [给协作单加条评论，提醒成员核对开放日期](../../tests/goals-org.test.mjs#L261) | 1 / 1 | 执行记录 |
| 186 | M41 多人协作 | `submit` | [以编辑身份给协作单提交第一稿，写周三开放](../../tests/goals-org.test.mjs#L264) | 1 / 1 | 执行记录 |
| 187 | M41 多人协作 | `approve` | [确认验收通过开放日多人协作单的新稿](../../tests/goals-org.test.mjs#L274) | 1 / 1 | 执行记录 |
| 188 | M41 多人协作 | `return` | [退回开放日多人协作稿，要求补上接待人](../../tests/goals-org.test.mjs#L267) | 1 / 1 | 执行记录 |
| 189 | M41 多人协作 | `delete` | [永久删除这份已办完的多人协作单和历史讨论](../../tests/goals-org.test.mjs#L283) | 1 / 1 | 执行记录 |
| 190 | M41 多人协作 | `extract` | [把开放日协作单的原材料单独交云端摘录，先不交稿](../../tests/goals-org.test.mjs#L269) | 1 / 1 | 执行记录 |
| 191 | M41 多人协作 | `submitJob` | [把刚完成的同源云端摘录交回开放日协作单作为第二稿](../../tests/goals-org.test.mjs#L271) | 1 / 1 | 执行记录 |
| 192 | M41 多人协作 | `document` | [把协作单验收稿转入我公司的办公文档](../../tests/goals-org.test.mjs#L276) | 1 / 1 | 执行记录 |
| 193 | M41 多人协作 | `download` | [下载开放日多人协作单已验收的稿件](../../tests/goals-org.test.mjs#L279) | 1 / 1 | 执行记录 |
| 194 | M42 消息中心 | `list` | [帮我查当前消息中心的未读消息。](../../tests/goals-workplace.test.mjs#L101) | 0 / 1 | 查询结果 |
| 195 | M42 消息中心 | `mark` | [把刚才这条等待补料的消息标成已读。](../../tests/goals-workplace.test.mjs#L103) | 1 / 1 | 执行记录 |
| 196 | M42 消息中心 | `notify` | [在当前浏览器页面开启系统消息提醒。](../../tests/goals-workplace.test.mjs#L105) | 1 / 1 | 执行记录 |
| 197 | M42 消息中心 | `sync` | [从当前云端账号刷新一次消息中心。](../../tests/goals-workplace.test.mjs#L107) | 0 / 1 | 查询结果 |
| 198 | M43 自主规划 | `candidates` | [查询本机原文规划的步骤、候选人和复盘规则。](../../tests/goals-execution.test.mjs#L130) | 0 / 1 | 查询结果 |
| 199 | M43 自主规划 | `run` | [请把材料按本地原文规划执行一步。](../../tests/goals-execution.test.mjs#L132)<br>[把刚才的本地原文计划继续执行到完成。](../../tests/goals-execution.test.mjs#L135) | 2 / 2 | 执行记录 |
| 200 | M43 自主规划 | `status` | [查看本次对话里刚才原文规划的进度和补料需求。](../../tests/goals-execution.test.mjs#L133) | 0 / 1 | 查询结果 |
| 201 | M44 代码运行 | `environment` | [查看隔离容器的 Python 运行环境及可用离线包。](../../tests/goals-execution.test.mjs#L114) | 0 / 1 | 查询结果 |
| 202 | M44 代码运行 | `run` | [在隔离容器内用 Python 算四加五，结果保存到公司文档。](../../tests/goals-execution.test.mjs#L116) | 1 / 1 | 执行记录 |
| 203 | M45 浏览器助手 | `sites` | [浏览器助手获准访问哪些公开静态站点？](../../tests/goals-browsing.test.mjs#L46) | 0 / 1 | 查询结果 |
| 204 | M45 浏览器助手 | `open` | [请用静态浏览器访问公开页面 https://catalog.example.org/catalog](../../tests/goals-browsing.test.mjs#L47) | 1 / 1 | 执行记录 |
| 205 | M45 浏览器助手 | `history` | [查看静态浏览器在本次对话留下的网页快照及表格数量。](../../tests/goals-browsing.test.mjs#L49) | 0 / 1 | 查询结果 |
| 206 | M45 浏览器助手 | `links` | [帮我找出展厅目录网页快照里的同站链接。](../../tests/goals-browsing.test.mjs#L52) | 0 / 1 | 查询结果 |
| 207 | M45 浏览器助手 | `forms` | [页面上有哪些可以安全提交的公开查询表单？](../../tests/goals-browsing.test.mjs#L54) | 0 / 1 | 查询结果 |
| 208 | M45 浏览器助手 | `next` | [推荐一下从目录的哪张表能提取所有余位数据，先别保存。](../../tests/goals-browsing.test.mjs#L56) | 0 / 1 | 查询结果 |
| 209 | M45 浏览器助手 | `follow` | [请从目录快照跟随“查看展厅”的同源链接。](../../tests/goals-browsing.test.mjs#L58) | 1 / 1 | 执行记录 |
| 210 | M45 浏览器助手 | `submit` | [在目录的公开查询表单里填入 room 并提交。](../../tests/goals-browsing.test.mjs#L60) | 1 / 1 | 执行记录 |
| 211 | M45 浏览器助手 | `extract` | [将目录快照首张表的第二行提取到办公文档《展厅余位》。](../../tests/goals-browsing.test.mjs#L62) | 1 / 1 | 执行记录 |
| 212 | M46 技能进化 | `versions` | [列出全公司技能进化的分工规则历史版本和生效版本。](../../tests/goals-resources.test.mjs#L176) | 0 / 1 | 查询结果 |
| 213 | M46 技能进化 | `evidence` | [根据下次交稿补齐负责人和期限的反馈，为全公司分工规则提取候选依据。](../../tests/goals-resources.test.mjs#L170) | 0 / 1 | 查询结果 |
| 214 | M46 技能进化 | `compare` | [先用示例比较刚才这项候选分工规则启用前后的效果。](../../tests/goals-resources.test.mjs#L172) | 0 / 1 | 查询结果 |
| 215 | M46 技能进化 | `publish` | [在全公司发布刚才比较过的第一条分工规则。](../../tests/goals-resources.test.mjs#L175) | 1 / 1 | 执行记录 |
| 216 | M46 技能进化 | `switch` | [把全公司分工规则切换为停用状态。](../../tests/goals-resources.test.mjs#L179) | 1 / 1 | 执行记录 |
| 217 | M46 技能进化 | `forget` | [永久删除刚停用的全公司技能进化规则及历史版本。](../../tests/goals-resources.test.mjs#L181) | 1 / 1 | 执行记录 |
| 218 | M47 执行观测 | `report` | [查询本机执行轨迹的状态、用时与费用统计。](../../tests/goals-execution.test.mjs#L119)<br>[确认本机执行轨迹是否已经清空。](../../tests/goals-execution.test.mjs#L125) | 0 / 2 | 查询结果 |
| 219 | M47 执行观测 | `export` | [把脱敏的执行链路报告导出到本机。](../../tests/goals-execution.test.mjs#L121) | 1 / 1 | 执行记录 |
| 220 | M47 执行观测 | `clear` | [清除本公司的本机执行轨迹，保留账本和工作。](../../tests/goals-execution.test.mjs#L123) | 1 / 1 | 执行记录 |
| 221 | M49 动态浏览器 | `status` | [动态浏览器的匿名引擎是否可用，有哪些开放的站点？](../../tests/goals-browsing.test.mjs#L71) | 0 / 1 | 查询结果 |
| 222 | M49 动态浏览器 | `open` | [使用动态浏览器匿名打开 https://catalog.example.org/catalog](../../tests/goals-browsing.test.mjs#L74) | 1 / 1 | 执行记录 |
| 223 | M49 动态浏览器 | `controls` | [匿名动态页面现在有哪些控件可以用？](../../tests/goals-browsing.test.mjs#L75) | 0 / 1 | 查询结果 |
| 224 | M49 动态浏览器 | `step` | [用动态页面上的搜索框查询展厅。](../../tests/goals-browsing.test.mjs#L77) | 1 / 1 | 执行记录 |
| 225 | M49 动态浏览器 | `export` | [把匿名动态浏览器摘录导出为办公文档《展厅查询》。](../../tests/goals-browsing.test.mjs#L84) | 1 / 1 | 执行记录 |
| 226 | M49 动态浏览器 | `sites` | [本人可在哪些可信站点开专用登录窗口？](../../tests/goals-browsing.test.mjs#L86) | 0 / 1 | 查询结果 |
| 227 | M49 动态浏览器 | `window` | [为 https://catalog.example.org 开启本人专用窗口，登录由我完成。](../../tests/goals-browsing.test.mjs#L87) | 1 / 1 | 执行记录 |
| 228 | M49 动态浏览器 | `receive` | [先接收我在专用窗口下载的最新 CSV，只给我看。](../../tests/goals-browsing.test.mjs#L91) | 1 / 1 | 执行记录 |
| 229 | M49 动态浏览器 | `save` | [将专用窗口刚接收的 CSV 存成办公文档《展厅时段》。](../../tests/goals-browsing.test.mjs#L95) | 1 / 1 | 执行记录 |
| 230 | M49 动态浏览器 | `close` | [关闭动态浏览器的本人专用窗口并清除预览。](../../tests/goals-browsing.test.mjs#L97)<br>[关闭动态浏览器匿名会话。](../../tests/goals-browsing.test.mjs#L99) | 2 / 2 | 执行记录 |
| 231 | M50 持久工作区 | `list` | [列出公司持久工作区，以及默认工作区的历史版本和文件清单。](../../tests/goals-files.test.mjs#L61) | 0 / 1 | 查询结果 |
| 232 | M50 持久工作区 | `read` | [在这里给我显示默认工作区里的订单表原文。](../../tests/goals-files.test.mjs#L68) | 1 / 1 | 执行记录 |
| 233 | M50 持久工作区 | `create` | [为我新建一个叫春季备份的独立持久工作区。](../../tests/goals-files.test.mjs#L58) | 1 / 1 | 执行记录 |
| 234 | M50 持久工作区 | `save` | [把本次上传的订单表保存为默认持久工作区的输入文件。](../../tests/goals-files.test.mjs#L65) | 1 / 1 | 执行记录 |
| 235 | M50 持久工作区 | `remove` | [仅从默认工作区移除这份订单表，历史记录先保留。](../../tests/goals-files.test.mjs#L100) | 1 / 1 | 执行记录 |
| 236 | M50 持久工作区 | `erase` | [永久清空默认工作区，连同全部历史版本一起清除。](../../tests/goals-files.test.mjs#L103) | 1 / 1 | 执行记录 |
| 237 | M50 持久工作区 | `restore` | [把默认工作区的内容恢复到第一个历史版本。](../../tests/goals-files.test.mjs#L98) | 1 / 1 | 执行记录 |
| 238 | M50 持久工作区 | `summarize` | [汇总默认工作区的订单表第二列金额，把报告写回工作区。](../../tests/goals-files.test.mjs#L77) | 1 / 1 | 执行记录 |
| 239 | M50 持久工作区 | `download` | [把持久工作区刚生成的汇总报告下载给我。](../../tests/goals-files.test.mjs#L80) | 1 / 1 | 执行记录 |
| 240 | M50 持久工作区 | `assign` | [把默认工作区中的订单表交给小满，安排她核对费用。](../../tests/goals-files.test.mjs#L71) | 1 / 1 | 接单编号 |
| 241 | M50 持久工作区 | `environment` | [帮我看看持久工作区的 Python 隔离运行环境是否可用，有哪些离线包。](../../tests/goals-files.test.mjs#L83) | 0 / 1 | 查询结果 |
| 242 | M50 持久工作区 | `program` | [在默认工作区保存一份接收订单表、输出完成标记文件的 Python 运行配置，先别执行。](../../tests/goals-files.test.mjs#L85) | 1 / 1 | 执行记录 |
| 243 | M50 持久工作区 | `run` | [执行默认工作区保存的程序，只把 report.txt 归档到工作区。](../../tests/goals-files.test.mjs#L90) | 1 / 1 | 执行记录 |
| 244 | M51 团队通信 | `status` | [本地团队协商演练有哪些主管和候选协作人？](../../tests/goals-execution.test.mjs#L137) | 0 / 1 | 查询结果 |
| 245 | M51 团队通信 | `suggest` | [让主管模型通过匿名候选序号推荐协商人选。](../../tests/goals-execution.test.mjs#L143) | 1 / 1 | 执行记录 |
| 246 | M51 团队通信 | `run` | [请主管按给出的材料和人选开始本地协商演练，推进至交稿。](../../tests/goals-execution.test.mjs#L145) | 1 / 1 | 执行记录 |
| 247 | M52 质量评估 | `review` | [对照原文做开放日简报质量核查，修复错误的余位合计后再验一遍。](../../tests/goals-projects.test.mjs#L191) | 0 / 1 | 查询结果 |
| 248 | M53 上下文引擎 | `compact` | [请给林夏压缩这份退货上下文，预算八十，保存文档《新款说明》。](../../tests/goals-resources.test.mjs#L188) | 1 / 1 | 执行记录 |
| 249 | M53 上下文引擎 | `clear` | [清空当前公司的上下文压缩缓存。](../../tests/goals-resources.test.mjs#L191) | 1 / 1 | 执行记录 |
| 250 | M54 企业记忆 | `list` | [列出林夏的企业记忆索引及其状态。](../../tests/goals-resources.test.mjs#L204) | 0 / 1 | 查询结果 |
| 251 | M54 企业记忆 | `index` | [为林夏的新款说明建立企业记忆索引。](../../tests/goals-resources.test.mjs#L196) | 1 / 1 | 执行记录 |
| 252 | M54 企业记忆 | `temporary` | [为林夏临时检索这份退货资料，不写入企业记忆索引。](../../tests/goals-resources.test.mjs#L193) | 0 / 1 | 查询结果 |
| 253 | M54 企业记忆 | `search` | [查林夏的企业记忆索引，哪些行与退货相关？](../../tests/goals-resources.test.mjs#L197) | 0 / 1 | 查询结果 |
| 254 | M54 企业记忆 | `extract` | [把林夏在企业记忆中召回的第一条退货依据展示给我核对。](../../tests/goals-resources.test.mjs#L200) | 1 / 1 | 执行记录 |
| 255 | M54 企业记忆 | `retire` | [撤回林夏这份企业记忆的内容，保留索引。](../../tests/goals-resources.test.mjs#L203) | 1 / 1 | 执行记录 |
| 256 | M55 插件中心 | `market` | [插件市场里有哪些内置插件和所需权限？](../../tests/goals-resources.test.mjs#L268) | 0 / 1 | 查询结果 |
| 257 | M55 插件中心 | `installed` | [查插件中心当前安装状态、版本及隔离记录数量。](../../tests/goals-resources.test.mjs#L271) | 0 / 1 | 查询结果 |
| 258 | M55 插件中心 | `install` | [从插件市场安装售后条款筛选插件。](../../tests/goals-resources.test.mjs#L270)<br>[用附上的声明清单更新售后条款筛选插件到新版。](../../tests/goals-resources.test.mjs#L286) | 2 / 2 | 执行记录 |
| 259 | M55 插件中心 | `rollback` | [将售后条款筛选插件还原到上个可用版本。](../../tests/goals-resources.test.mjs#L288) | 1 / 1 | 执行记录 |
| 260 | M55 插件中心 | `status` | [停用售后条款筛选插件，保留安装记录。](../../tests/goals-resources.test.mjs#L290) | 1 / 1 | 执行记录 |
| 261 | M55 插件中心 | `clear` | [清除插件中心的隔离记录，保留正常安装的插件。](../../tests/goals-resources.test.mjs#L292) | 1 / 1 | 执行记录 |
| 262 | M55 插件中心 | `export` | [请下载售后条款筛选插件的声明文件。](../../tests/goals-resources.test.mjs#L282) | 1 / 1 | 执行记录 |
| 263 | M55 插件中心 | `run` | [对退货说明运行售后条款筛选插件。](../../tests/goals-resources.test.mjs#L274) | 1 / 1 | 执行记录 |
| 264 | M56 可视化工作流 | `list` | [看看本机有哪些工作流模板，各自多少个节点。](../../tests/goals-projects.test.mjs#L217) | 0 / 1 | 查询结果 |
| 265 | M56 可视化工作流 | `plan` | [检查从输入到筛选含合计的行再到输出的工作流，告诉我节点分几层。](../../tests/goals-projects.test.mjs#L212) | 0 / 1 | 查询结果 |
| 266 | M56 可视化工作流 | `template` | [把这个只保留合计行的工作流保存为本机模板“提取合计”。](../../tests/goals-projects.test.mjs#L215) | 1 / 1 | 执行记录 |
| 267 | M56 可视化工作流 | `run` | [用提取合计模板实际处理这份账目，返回筛选出的文字。](../../tests/goals-projects.test.mjs#L219) | 1 / 1 | 执行记录 |
| 268 | M57 Agent 评测 | `grade` | [给送货简报按原句逐句评分，要求必须保留周五送货。](../../tests/goals-projects.test.mjs#L197) | 0 / 1 | 查询结果 |
| 269 | M57 Agent 评测 | `compare` | [用同一份送货试题比较目标检索和首两句摘录两种策略的表现。](../../tests/goals-projects.test.mjs#L202) | 0 / 1 | 查询结果 |
| 270 | M58 桌面操作 | `convert` | [请将“本周五完成排期。”转成名为排期的纯文本文件，写入公司桌面交付目录。](../../tests/goals-files.test.mjs#L113) | 1 / 1 | 执行记录 |
| 271 | M58 桌面操作 | `launch` | [在访达里定位刚写入桌面交付目录的排期文本文件。](../../tests/goals-files.test.mjs#L121) | 1 / 1 | 执行记录 |
| 272 | M58 桌面操作 | `list` | [只给我看看本公司桌面交付目录中的文件清单和大小。](../../tests/goals-files.test.mjs#L119) | 1 / 1 | 执行记录 |
| 273 | M58 桌面操作 | `read` | [将桌面交付目录里的排期文本文件读回，另存为办公文档。](../../tests/goals-files.test.mjs#L124) | 1 / 1 | 执行记录 |
| 274 | M59 企业组织 | `roles` | [查询企业组织的角色和各自权限](../../tests/goals-org.test.mjs#L290) | 0 / 1 | 查询结果 |
| 275 | M59 企业组织 | `list` | [列出我所属的企业组织和收到的组织邀请](../../tests/goals-org.test.mjs#L293)<br>[查看当前账号的企业组织和权限](../../tests/goals-org.test.mjs#L346) | 0 / 9 | 查询结果 |
| 276 | M59 企业组织 | `inspect` | [查青田组织的部门、成员和未处理邀请](../../tests/goals-org.test.mjs#L297) | 0 / 18 | 查询结果 |
| 277 | M59 企业组织 | `select` | [把当前企业组织切换到青田](../../tests/goals-org.test.mjs#L295) | 1 / 1 | 执行记录 |
| 278 | M59 企业组织 | `create` | [在企业账号下创建青田组织](../../tests/goals-org.test.mjs#L292)<br>[给企业账号创建云帆组织](../../tests/goals-org.test.mjs#L345) | 2 / 2 | 执行记录 |
| 279 | M59 企业组织 | `department` | [在青田企业组织下增设值班部](../../tests/goals-org.test.mjs#L299) | 1 / 1 | 执行记录 |
| 280 | M59 企业组织 | `editDepartment` | [把青田组织的值班部改名为运营部](../../tests/goals-org.test.mjs#L301) | 1 / 1 | 执行记录 |
| 281 | M59 企业组织 | `removeDepartment` | [删除青田组织已经空出的运营部](../../tests/goals-org.test.mjs#L333) | 1 / 1 | 执行记录 |
| 282 | M59 企业组织 | `invite` | [邀请沙盒乙作为只读成员加入青田企业的运营部](../../tests/goals-org.test.mjs#L304) | 4 / 4 | 执行记录 |
| 283 | M59 企业组织 | `update` | [将青田组织的沙盒乙调到根级，改任调度员](../../tests/goals-org.test.mjs#L328) | 1 / 1 | 执行记录 |
| 284 | M59 企业组织 | `revoke` | [把成员沙盒乙移出青田企业组织](../../tests/goals-org.test.mjs#L331) | 1 / 1 | 执行记录 |
| 285 | M59 企业组织 | `cancel` | [撤销青田企业组织发给沙盒乙的加入邀请](../../tests/goals-org.test.mjs#L309) | 1 / 1 | 执行记录 |
| 286 | M59 企业组织 | `leave` | [从我加入的青田企业组织退出](../../tests/goals-org.test.mjs#L321) | 1 / 1 | 执行记录 |
| 287 | M59 企业组织 | `join` | [接受青田企业组织发来的新邀请并加入](../../tests/goals-org.test.mjs#L319)<br>[再次加入邀请我的青田企业组织](../../tests/goals-org.test.mjs#L326) | 2 / 2 | 执行记录 |
| 288 | M59 企业组织 | `decline` | [拒绝青田企业组织发来的只读成员邀请](../../tests/goals-org.test.mjs#L314) | 1 / 1 | 执行记录 |
| 289 | M59 企业组织 | `audit` | [把青田企业组织的操作审计记录匿名导出](../../tests/goals-org.test.mjs#L335) | 1 / 1 | 执行记录 |
| 290 | M60 分布式调度 | `list` | [查云帆分布式调度的执行节点和待派队列](../../tests/goals-org.test.mjs#L347) | 0 / 6 | 查询结果 |
| 291 | M60 分布式调度 | `register` | [给云帆的分布式调度注册执行节点东站并下载一次性密钥](../../tests/goals-org.test.mjs#L355) | 1 / 1 | 执行记录 |
| 292 | M60 分布式调度 | `revoke` | [撤销云帆的东站执行节点](../../tests/goals-org.test.mjs#L361) | 1 / 1 | 执行记录 |
| 293 | M60 分布式调度 | `submit` | [把开放日资料提交到云帆组织的节点队列做原文摘录](../../tests/goals-org.test.mjs#L364)<br>[给组织的分布式调度队列再派一份开放日原句摘录任务](../../tests/goals-org.test.mjs#L367) | 2 / 2 | 执行记录 |
| 294 | M60 分布式调度 | `cancel` | [取消分布式队列里还没执行的开放日任务](../../tests/goals-org.test.mjs#L365) | 1 / 1 | 执行记录 |
| 295 | M60 分布式调度 | `local` | [让本站完成执行节点队列最前面的摘录任务](../../tests/goals-org.test.mjs#L369) | 1 / 1 | 执行记录 |
| 296 | M60 分布式调度 | `download` | [下载执行节点已交付的开放日摘录稿](../../tests/goals-org.test.mjs#L371) | 1 / 1 | 执行记录 |
| 297 | M61 订阅与计费 | `estimate` | [按示例套餐试算一百零一个单位的订阅费用](../../tests/goals-org.test.mjs#L349) | 0 / 1 | 查询结果 |
| 298 | M61 订阅与计费 | `summary` | [核对云帆组织当月的订阅状态和用量账单](../../tests/goals-org.test.mjs#L348) | 0 / 5 | 查询结果 |
| 299 | M61 订阅与计费 | `export` | [下载云帆企业订阅的匿名月用量账单表格](../../tests/goals-org.test.mjs#L377) | 1 / 1 | 执行记录 |
| 300 | M61 订阅与计费 | `checkout` | [给云帆组织的订阅创建结账链接并打开支付页](../../tests/goals-org.test.mjs#L350) | 1 / 1 | 执行记录 |
| 301 | M61 订阅与计费 | `sync` | [把云帆订阅本月已确认的超额用量上报给计费平台](../../tests/goals-org.test.mjs#L374) | 1 / 1 | 执行记录 |
| 302 | M61 订阅与计费 | `cancel` | [把云帆订阅改为到期取消续订](../../tests/goals-org.test.mjs#L379) | 1 / 1 | 执行记录 |
| 303 | M62 Mac 客户端 | `status` | [检查苹果电脑客户端能否逐次核准原生请求](../../tests/goals-org.test.mjs#L135) | 0 / 1 | 查询结果 |
| 304 | M62 Mac 客户端 | `notifications` | [开启苹果电脑离线工作台的原生未读提醒](../../tests/goals-org.test.mjs#L137) | 1 / 1 | 执行记录 |
| 305 | M62 Mac 客户端 | `test` | [请苹果电脑客户端发送一条系统提醒测试](../../tests/goals-org.test.mjs#L138) | 1 / 1 | 执行记录 |
| 306 | M62 Mac 客户端 | `service` | [连接苹果电脑客户端的本机服务窗口](../../tests/goals-org.test.mjs#L136) | 0 / 1 | 查询结果 |
| 307 | M62 Mac 客户端 | `update` | [请苹果电脑客户端检查有没有签名更新](../../tests/goals-org.test.mjs#L139) | 1 / 1 | 执行记录 |
| 308 | M62 Mac 客户端 | `hide` | [将苹果电脑的服务窗口收起到菜单栏](../../tests/goals-org.test.mjs#L140) | 1 / 1 | 执行记录 |
| 309 | M63 项目排期 | `list` | [列出所有交付排期，告诉我当前选中的是哪个，员工负荷如何。](../../tests/goals-projects.test.mjs#L243) | 0 / 1 | 查询结果 |
| 310 | M63 项目排期 | `estimate` | [按最多三人并行试算读书会的四项排期任务总工期，先不要保存。](../../tests/goals-projects.test.mjs#L230) | 0 / 1 | 查询结果 |
| 311 | M63 项目排期 | `create` | [用这份材料和四项分工新建山野书店读书会交付排期，截止到 2032 年 2 月 3 日 13 点 15 分。](../../tests/goals-projects.test.mjs#L233) | 1 / 1 | 执行记录 |
| 312 | M63 项目排期 | `select` | [把当前交付排期切回原来的山野书店读书会。](../../tests/goals-projects.test.mjs#L247) | 0 / 1 | 执行记录 |
| 313 | M63 项目排期 | `update` | [把山野书店读书会的排期复制一份作为独立的备用排期。](../../tests/goals-projects.test.mjs#L239) | 1 / 1 | 执行记录 |
| 314 | M64 并行执行 | `inspect` | [查读书会当前并行执行批次还能跑哪些任务，本机摘录有没有限制。](../../tests/goals-projects.test.mjs#L250) | 0 / 1 | 查询结果 |
| 315 | M64 并行执行 | `run` | [用本机摘录并行执行读书会当前批次所有未完成任务。](../../tests/goals-projects.test.mjs#L252) | 1 / 1 | 执行记录 |
| 316 | M65 版本审批 | `inspect` | [核查读书会第一项任务第一稿的引用、版本差异和审批阻碍。](../../tests/goals-projects.test.mjs#L258) | 0 / 1 | 查询结果 |
| 317 | M65 版本审批 | `decide` | [批准读书会当前待审任务的第一稿，请按前置依赖顺序一稿一稿地核准。](../../tests/goals-projects.test.mjs#L263) | 4 / 4 | 执行记录 |
| 318 | M66 交付打包 | `verify` | [请核验刚上传的交付压缩包，对照读书会当前批准版本确认一致。](../../tests/goals-projects.test.mjs#L273) | 0 / 1 | 查询结果 |
| 319 | M66 交付打包 | `pack` | [把读书会已批准的四份稿件打成交付压缩包并下载，不附完整原文。](../../tests/goals-projects.test.mjs#L269) | 1 / 1 | 执行记录 |
| 320 | M67 项目回放 | `replay` | [按事件顺序回放读书会项目进展，告诉我最后发生了什么。](../../tests/goals-projects.test.mjs#L277) | 0 / 1 | 查询结果 |
| 321 | M67 项目回放 | `export` | [把读书会项目的脱敏回放统计下载给我。](../../tests/goals-projects.test.mjs#L279) | 1 / 1 | 执行记录 |
| 322 | M68 员工会话 | `summary` | [查看林夏个人会话的轮次和偏好设置状态。](../../tests/goals-workplace.test.mjs#L55) | 0 / 1 | 查询结果 |
| 323 | M68 员工会话 | `preference` | [把林夏的长期工作偏好改为先写结论。](../../tests/goals-workplace.test.mjs#L58) | 1 / 1 | 执行记录 |
| 324 | M68 员工会话 | `memory` | [给林夏的个人会话记忆里加一条交稿准则，日期一律写明年份。](../../tests/goals-workplace.test.mjs#L60) | 1 / 1 | 执行记录 |
| 325 | M68 员工会话 | `experience` | [把核对清单前要确认版本的做法，作为林夏从刚交付这单获得的个人经验保存。](../../tests/goals-workplace.test.mjs#L64) | 1 / 1 | 执行记录 |
| 326 | M69 工具授权 | `available` | [林夏这单可以单独选用哪些已授权的扩展工具？](../../tests/goals-workplace.test.mjs#L43) | 0 / 1 | 查询结果 |
| 327 | M69 工具授权 | `revoke` | [撤销本单核对技能的工具授权并停止原单。](../../tests/goals-workplace.test.mjs#L81) | 1 / 1 | 执行记录 |
| 328 | M70 同事协作 | `progress` | [看这单的同事协作消息类型和各分支进度。](../../tests/goals-workplace.test.mjs#L51) | 0 / 1 | 查询结果 |
| 329 | M71 自主派工 | `inspect` | [核对这张自主派工单的授权、消耗和交稿版本。](../../tests/goals-workplace.test.mjs#L49) | 0 / 1 | 查询结果 |
| 330 | M71 自主派工 | `export` | [下载这个自主工作单的待验收交稿。](../../tests/goals-workplace.test.mjs#L53) | 1 / 1 | 执行记录 |
| 331 | M72 员工后台 | `remove` | [在员工后台永久移除这份已结束且已核账的工作单及其分支。](../../tests/goals-workplace.test.mjs#L68) | 1 / 1 | 执行记录 |
| 332 | M72 员工后台 | `wake` | [把后台等待补料的这张工单设为静默等待。](../../tests/goals-workplace.test.mjs#L79) | 1 / 1 | 执行记录 |
| 333 | M72 员工后台 | `intervene` | [停止员工后台的另一张在途工作单。](../../tests/goals-workplace.test.mjs#L87) | 1 / 1 | 执行记录 |
| 334 | M76 工作状态 | `list` | [查看林夏的真实工作状态列表。](../../tests/goals-workplace.test.mjs#L47) | 0 / 1 | 查询结果 |
