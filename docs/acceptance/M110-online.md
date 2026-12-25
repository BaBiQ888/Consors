# 329 项公司助手操作的线上实测

[返回业务清单](../architecture/business-tools.md) · [公司助手说明](../guides/company-assistant.md) · [早期受控验收](M110-dialogs.md)

当前按模块和动作名去重，329 项中有 **55 项收到完整页面结果，274 项仍需完整验证**。同项重试、到访不同房间、重复办理前置业务都只计一项。两轮线上测试仅向模型提供中文需求、合成材料、授权状态、工具契约和新产生的观察。预期动作只用于验收及限制确认，未回放模型决定或传入预填业务参数。

| 最远进展 | 项数 | 判断依据 |
| --- | ---: | --- |
| 页面收到结果 | 55 | 编译页面、实际网关和独立数据库收到目标工具观察、最终回复。变更另需执行记录或接单提示 |
| 仅组件联调 | 0 | 真实模型及组件规划通过，部分服务端口受控，仍需在编译页面验证 |
| 待复验 | 9 | 未通过目标操作、回执或业务状态校验，或服务中断 |
| 额度阻断 | 0 | 模型未给出决定就明确拒绝额度 |
| 待测 | 265 | 尚无线上调用记录 |

## Gemini 免费层续测

在未绑定付费结算的独立 Google AI Studio 项目中创建专用连接。保留原公司默认模型，只在隔离服务按别名选择 Gemini。最初的 3.1 Flash-Lite 返回过工具决定，后续因服务不可用中断。改用同一项目的 3.5 Flash-Lite，并核对本机连接保存回执。通过已有本机网络代理连接，保持 HTTPS 证书校验。没有把订阅赠金当作免费层。

共 139 次需求提交，涉及 60 个不同操作，其中 71 次取得目标结果。51 个不同操作取得过结果，新增 45 项。已解析的生成响应包含 2,684,779 个输入和 24,834 个输出 token。次数包含重试及连接中断，排除连接查询，不能由此推断实际账单、任意请求成功率或全部参数均已验证。

- 模型把普通招聘和模板录用混用，纠正后曾连续无法生成合法的嵌套 JSON。Gemini 适配器现用独立的参数名和值，拒绝重名、拼接和非文本值，业务校验保持不变。复验中模型自己查到商品编号，确认后在存档查到新员工姓名及岗位。
- 本地定时摘录曾被误选为消耗模型额度的自主计划，验收未批准。修正工具说明，结束可选项显式区分完成和继续。定时摘录及立即执行均获得服务回执。下载晨报取得非空文件。
- 材料试岗曾被错误地转成向未入职人员派工。复验同时检查各候选人的试岗结果。录用、成长查询、培训及晋升都取得页面结果，另核对录用后岗位与培训后工作风格。
- 校验失败时，助手可见该操作的公开字段说明，无自动补值。专用工具返回后会看到相关的专业业务，减少混用原生操作。实际调用、数据范围、授权与撤销仍由原业务处理。
- 首轮会议选择出现过发言误派工、无效操作名纠正后仍放弃草稿、员工不能整理交付的问题。为隔离员工按用途声明发言和本地摘录两项已有权限。真实生成的发言经确认写入会议，交付形成待验收工作，原始纪要下载非空，移除会议后交付仍在。五项均有页面结果。未给真实员工改权。
- 经营汇总核对到可关联的任务，导出取得非空表格。登记费用时，工具说明补充了关联编号的来源及日期与金额格式。核验以实际支出及关联的任务为准，不接受仅有文字承诺的答复。
- 生成请求碰到过每分钟限流，暂停后降低调用频率。模型服务返回 429 时，按明确的配额时段区分日限额与分钟限额。503 提示服务暂时不可用。验收仅在 Gemini 明确拒绝生成、无重试指示且预算允许时对临时不可用等待重试一次，产品不会据此重发业务。
- 经营登记独立复测时，没有向模型提供任务编号。它先查目录和经营汇总，再办理关联，最终在合成账本核对到指定任务、设计费用及 3.25 美元支出。混合场景中的首次断言误用任务顺序，未计为成功，已改为按业务对象核对。
- 早九点巡检核对到员工、时间与每日频次。调度原文最初只有行动和风险，服务拒绝凭空提炼要点。补入合成活动的主题和场地事实后，模型创建本地摘录调度，调度凭证对应到真实协作记录。
- 团队候选和本地协作核对了候选人及团队记录。停止动作需要还在执行的工作。增加在线模型协作场景，观察到子步骤更新误使草稿过期。改为检查活动协作单的人员、状态、授权及其他工作，忽略同一单中进度和调用次数的变化。单已结束仍会中止，不能把自然完结算作成功停止。
- 已在合成工作区列出行业模板、新建软件公司。切换会关闭原会话，因此同时核对模型动作、工具观察、确认、新活动公司、模板和进入提示。楼名曾被误认为部门名，房间改造也曾被当成培训。修正说明后，重新办理了启用、命名、装修、设置用途和来访。另一次启用仍误选部门，历史通过保留，失败同样计入分母。
- 模型连接管理在临时服务的独立注册表中办理。仅给登记练习的独立凭据框提供一次性随机值，示例地址不可解析。未调用示例地址、未修改操作者的定价和默认选择。模型验收动作自带通知样例，通知内容和验收决定均由真实请求生成。
- 在工作量较大的新协作中，由模型调取真实工作状态并发出停止请求。确认一次后活动单由一变零，协作记录为 stopped。期间另有一个并发生成请求中断，未将该生成算作成功，也无法从本地判断供应商如何计量。服务可能在助理收到回执后才返回员工的用量，汇总只包含写入记录时已解析的部分。
- 员工模型验收最初核对的是页面尚未刷新的通用账本。复验按页面回执编号向服务逐项核对员工、完成状态、调用用量及通知验收通过标记。员工用量查询和脱敏导出也取得回执。
- 估算模型费用曾误选订阅套餐试算。修正后按实际输入、输出词元数返回路由报价。当前测试连接未填写参考单价，故提示无法估价，没有代填零价。执行轨迹统计、导出、清除均有回执，随后询问是否已清空时曾再次选清除，系统拦截。统计另列本机轨迹条数，保留账本和工作记录。
- 楼层续测从新公司开始，跳过不依赖的改名、装修和清单需求。楼层启用、房间改造、到访、培训、离开、图书馆摘录、机房权限和关闭楼层共 12 次连续取得结果。普通职业培训不计来访培训。机房观察含员工名、工具列表和模型可用性，图书馆返回摘录核对回执。

## 本轮停止点与未完成项

Google 最后一次在 43/run 续办中返回 HTTP 429，明确属于每日配额。该需求已有两次查询，没有完成业务动作。它计入待复验。表中「额度阻断」只统计模型未给出任何决定、也没有更早有效结果的操作。日限额拒绝后未再向模型发送请求，未开启结算或改用其他项目。首次重新验证时必须从新公司办理所需前置业务。

| 尚无完整结果 | 实际观察 | 下次核对 |
| --- | --- | --- |
| 39/draft、39/run | 误选普通工单，或查完名册便结束。没有员工原稿，运行未通过 | 语法查询已取得结果。重测起草和执行，确认预览源码与员工原稿一致，并核对输入文件的统计结果和保存的摘要 |
| 43/run、43/status | 误建项目、误派工、原文或目标不合规。空计划查询未视作成功，续办时额度中断 | 单独复测从材料提炼要点、行动和风险，核对原计划编号、单步状态及续办交付 |
| 48/candidates、48/run | 重复查询普通名册或直接结束 | 核对具备权限的本地规则决策人选和简报终态 |
| 51/status、51/suggest、51/run | 选择了正式团队协作或组队，未完成本地协商演练 | 核对本地协商候选池、匿名建议和最终交稿 |

这些场景已调整目录描述、缺参信息、同会话草稿及回执传递。部分调整尚未得到线上复验。尚无尝试的其他动作在下表逐项标为待测。模拟浏览器不等于实体桌面，未配置的外部接入和跨端授权不能由测试替代。本轮汇总采用完成落盘的逐条请求。一次楼层组因前置条件不成立而中断，未收到完整记录的在途改名不计入本轮次数。

## 首轮情况

首轮通过 HTTPS Responses 接口调用本机默认的 `deepseek-v4.1-flash-1214`。33 项发起过线上请求，其中 32 项至少收到一次模型决定，10 项在编译页面取得结果，留下 319 项需要完整验证。

组件组共 29 次描述，20 次收到目标结果。页面组共 17 次描述，13 次收到目标结果，包含不同房间的多次到访和离开。两组之间也有重复项。计数记录各阶段达到过的进展，不能推算线上成功率。两组已记录的用量合计为输入 1,187,136、输出 44,530 个 token，未计单独的连接诊断，也不等同于账单。

- 员工生活偏好修改先查业务目录及组织名单，再提交偏好修改。确认后对话里出现一条执行记录。生活日历查询直接返回，无需确认。日常互动先查日历再办理。
- 二楼装修和用途变更都先查楼层清单。登记来访时模型还查询了员工。后续房间各自重新办理到访和离开。页面组有四次在隔离公司内确认，分别为生活偏好、启用楼层、改名和调整房间用途。
- 晨报计划开始时选错工具。补充自主经营、定时摘录与调度的范围后，组件组观察到创建和立即执行。会议意见、员工发言也取得了真实返回。组件组部分运行中止，按已取得的逐项证据计数。
- 服务器后来对机房查询、商店查询及单独的连接诊断返回 403，明确提示免费额度耗尽。商店查询先前已有组件结果。保留仅免费设置，未切换服务或开启付费。

两轮页面组都通过进程内 HTTP 请求进入网关，采用临时数据库、合成组织和浏览器模拟环境。计数要求模型自己选中目标，系统将工具观察传回下一轮，最后明确结束、页面显示非空结果且没有警告。取得回执不保证自由文本逐字准确，也不能据此推定所有参数、落库字段和对外效果正确。新增的部分写后状态核验只用于后续运行。没有把接单视为交付，未访问真实业务账号、发送消息、操作桌面或付款。

### 首轮未完成的六项

| 操作 | 实测现象 | 改动和待核对项 |
| --- | --- | --- |
| 16/assign | 选了会议管理和普通派工，未走决议交办 | 区分组织讨论和会议决议转任务，复验执行清单与原会议的关系 |
| 19/summary | 已调用经营概览，又查工单和经营报告。组件环境缺少后续服务 | 换用编译页面与服务核验收支可关联的工单 |
| 21/train | 实际用了普通职业培训，没经过培训室的来访校验 | 分开说明普通培训与楼层来访培训，复验访客身份和工作风格 |
| 21/search | 先尝试未授权的管理查询，后续虽用对图书馆工具，仍被未解决的错误阻断 | 缺独立凭据时不提供管理函数，保留图书馆读者校验 |
| 24/hire | 已准备商店录用，最后要求补充信息，未提交 | 说明模板默认值和系统确认方式，复验姓名、岗位和工位 |
| 35/priorities | 重复请求已返回的空列表，触发终止 | 明确空结果含义。紧邻的相同只读查询最多提示一次，不再次执行。重复写入仍中止 |

此表保留首轮现象。最新状态以逐项进度为准。排查中也发现服务商把额度耗尽和权限不足都归入 403。现在只识别受限长度响应中的明确免费额度提示，其余情况保持原提示，不转发服务商原文。

## 继续验证

[线上测试入口](../../tests/company-online.test.mjs) 默认跳过。只有得到线上使用授权并确认可用额度时才单独运行。每次选一个业务域内的相关模块，使用新公司。依赖先前结果的请求要连同本组前置需求交给模型重新办理，不能从旧报告载入决定。下面的示例核对楼层业务到机房查询为止。

```sh
CONSORS_GOALS_CONNECTIONS="$LOCAL_CONNECTION_FILE" \
CONSORS_LIVE_ALIAS="$MODEL_ALIAS" CONSORS_LIVE_INTERVAL_MS=4700 \
CONSORS_LIVE_SCOPE=org:21 CONSORS_LIVE_UNTIL=21/tools \
CONSORS_LIVE_BUDGET=90 CONSORS_LIVE_REPORT="$PRIVATE_NEW_REPORT" \
npm run test:module -- tests/company-online.test.mjs
```

会议组和经营组分别按用户描述准备没有发言的合成会议、没有交付的在办工作。所有发言、决议、收支和服务回执都由当次运行产生。

连接文件沿用本机受保护的模型注册表。报告必须指向仓库外尚不存在的新文件，权限为 0600。只记录校验标识、摘要、工具名、状态、用量和耗时，不写密钥、工具参数、用户原文或回复正文。请求上限按次数计算，不能视为金额上限。认证、计费、禁止访问和限流响应会停止本组。每次启用前检查当前连接及授权。不要把连接文件、报告或运行数据提交到仓库。

[需求读取](../../tests/online-requests.mjs)只提取自然语言和核验标识。模型看到用户描述、合成材料、可用工具和当前状态。验收侧按标识核对返回及需要批准的目标，不向模型提示正确操作。没有配置的外部服务、授权、宿主、前置工作和附件仍需隔离准备，受阻项目不能算通过。各组按需单独运行，不能批量拼成全仓回归。

可用 `CONSORS_LIVE_FROM` 选择组内第一个起点，或用 `CONSORS_LIVE_UNTIL` 指定终点。两端均包含，按原始需求的出现顺序取范围。仅适用于独立需求或同组仍包含所有前置材料的场景。指定别名后只向该连接发送，别名不存在则停止。调用间隔按毫秒计算。可用 `CONSORS_LIVE_OMIT` 以逗号分隔跳过不依赖的动作，不能补入缺失的状态。`CONSORS_LIVE_STOP_ON_FAILURE=1` 用于依赖较强的组，失败后停止，保留已完成的尝试。

将范围设为 `management:13`，起点为 `13/collaborate`、终点为 `13/control` 且设置 `CONSORS_LIVE_MODEL_TEAM=1`，可以改用涉及多份稿件的在线协作，另需授权员工使用模型。停止时原单可能已完成，只有实际停止并查到对应状态才通过。

## 本机验证范围

串行运行 `npm run test:module -- tests/online-guards.test.mjs`（9 项）、`npm run test:module -- tests/business-catalog.test.mjs`（2 项）和 `npm run test:module -- tests/business-execution.test.mjs`（4 项）。这些检查只核对契约、权限和执行器，未产生线上通过数。未指定范围的线上入口默认跳过。复验时按实际调用更新下表，保留历史次数，未通过的结果不能覆盖为已完成。

## 逐项进度

下表的次数为各阶段收到目标结果的次数与该阶段发起次数。空白阶段记为「—」。链接指向用户描述所在行，仅取自然语言，不执行旧测试里的决定或参数。

| 序号 | 模块 | 操作 | 需求 | 组件 | 页面 | 进度 |
| ---: | --- | --- | --- | ---: | ---: | --- |
| 1 | 独立 调研交付 | `-1/produce` | [林夏带阿言和阿禾按五人核对网页的月价及限制，生成待审调研稿《新款说明》、文档与演示。](../../tests/goals-resources.test.mjs#L72) | — | — | 待测 |
| 2 | M12 自主经营 | `12/daily` | [今天公司晨报里有哪些员工和待办？](../../tests/goals-management.test.mjs#L31) | 3/3 | 1/1 | 页面收到结果 |
| 3 | M12 自主经营 | `12/export` | [请下载公司晨报和全员日报原稿。](../../tests/goals-management.test.mjs#L33) | 2/3 | 1/1 | 页面收到结果 |
| 4 | M12 自主经营 | `12/run` | [把刚建的早读定时计划现在立刻执行一次。](../../tests/goals-management.test.mjs#L41) | 1/1 | 1/2 | 页面收到结果 |
| 5 | M12 自主经营 | `12/digest` | [让阿言每天早上八点从工作动态摘录要点，计划叫早读。](../../tests/goals-management.test.mjs#L36) | 1/2 | 1/4 | 页面收到结果 |
| 6 | M13 团队协作 | `13/roster` | [谁能主持团队协作，林夏可以找哪些协作人？](../../tests/goals-management.test.mjs#L50) | 1/1 | 1/2 | 页面收到结果 |
| 7 | M13 团队协作 | `13/collaborate` | [请林夏主持团队协作，和阿言、阿禾用本地摘录整理这份材料的行动和风险。](../../tests/goals-management.test.mjs#L52) | 1/1 | 5/7 | 页面收到结果 |
| 8 | M13 团队协作 | `13/control` | [停止刚才林夏主持的团队协作单。](../../tests/goals-management.test.mjs#L57) | 1/1 | 1/6 | 页面收到结果 |
| 9 | M14 技能市场 | `14/list` | [列出本公司实际安装的技能及各自的授权员工。](../../tests/goals-resources.test.mjs#L238) | — | — | 待测 |
| 10 | M14 技能市场 | `14/parameters` | [这个新装的清单核查工具需要哪些参数，哪些是必填的？](../../tests/goals-resources.test.mjs#L232) | — | — | 待测 |
| 11 | M14 技能市场 | `14/receipts` | [查技能市场最近一次工具执行记录的员工和结果长度。](../../tests/goals-resources.test.mjs#L243) | — | — | 待测 |
| 12 | M14 技能市场 | `14/builtin` | [安装技能市场里的内置文档脱敏工具。](../../tests/goals-resources.test.mjs#L235) | — | — | 待测 |
| 13 | M14 技能市场 | `14/import` | [从这份技能说明文件导入校稿指令技能。](../../tests/goals-resources.test.mjs#L254)<br>[用修订的技能说明替换已安装的校稿指令。](../../tests/goals-resources.test.mjs#L255) | — | — | 待测 |
| 14 | M14 技能市场 | `14/catalog` | [技能市场配置了哪些工具连接器？](../../tests/goals-resources.test.mjs#L224)<br>[列出技能市场最近发现的 MCP 工具名称。](../../tests/goals-resources.test.mjs#L229) | — | — | 待测 |
| 15 | M14 技能市场 | `14/probe` | [请在技能市场探测本机清单检查的 MCP 连接器，拿到工具清单。](../../tests/goals-resources.test.mjs#L227) | — | — | 待测 |
| 16 | M14 技能市场 | `14/connect` | [安装刚探测到的清单检查连接器下的第一项工具。](../../tests/goals-resources.test.mjs#L231)<br>[从已配置连接器安装本机归档应用。](../../tests/goals-resources.test.mjs#L234) | — | — | 待测 |
| 17 | M14 技能市场 | `14/rollback` | [将校稿技能回退到更新前的版本并撤销原授权。](../../tests/goals-resources.test.mjs#L257) | — | — | 待测 |
| 18 | M14 技能市场 | `14/uninstall` | [卸载技能市场里的校稿指令。](../../tests/goals-resources.test.mjs#L259) | — | — | 待测 |
| 19 | M14 技能市场 | `14/grant` | [允许林夏使用本机归档工具。](../../tests/goals-resources.test.mjs#L236)<br>[把刚安装的脱敏技能单独授权给林夏。](../../tests/goals-resources.test.mjs#L237) | — | — | 待测 |
| 20 | M14 技能市场 | `14/export` | [把林夏最近一次脱敏技能输出另存为办公文档《脱敏结果》。](../../tests/goals-resources.test.mjs#L246) | — | — | 待测 |
| 21 | M14 技能市场 | `14/archive` | [通过林夏的归档工具将脱敏技能输出写入本机交付目录，标题为《核对稿》。](../../tests/goals-resources.test.mjs#L248) | — | — | 待测 |
| 22 | M14 技能市场 | `14/run` | [让林夏用已授权的内置脱敏技能处理邮箱 hello@example.org。](../../tests/goals-resources.test.mjs#L240) | — | — | 待测 |
| 23 | M15 企业知识库 | `15/list` | [查本机企业知识库里的《新款说明》和谁有权限阅读。](../../tests/goals-resources.test.mjs#L104) | — | — | 待测 |
| 24 | M15 企业知识库 | `15/sources` | [检查哪些现有任务稿件可收录到本地知识库。](../../tests/goals-resources.test.mjs#L78) | — | — | 待测 |
| 25 | M15 企业知识库 | `15/collect` | [把第一份任务稿以《决策依据》为名收录为全公司可读的知识库快照。](../../tests/goals-resources.test.mjs#L80) | — | — | 待测 |
| 26 | M15 企业知识库 | `15/add` | [把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。](../../tests/goals-resources.test.mjs#L101) | — | — | 待测 |
| 27 | M15 企业知识库 | `15/revise` | [修订本机知识库《新款说明》为自签收之日起七天可退货，沿用读者范围。](../../tests/goals-resources.test.mjs#L127) | — | — | 待测 |
| 28 | M15 企业知识库 | `15/grant` | [将本机知识库的《新款说明》授权给全公司阅读。](../../tests/goals-resources.test.mjs#L107) | — | — | 待测 |
| 29 | M15 企业知识库 | `15/retire` | [永久删除知识库里已停用的旧版《新款说明》。](../../tests/goals-resources.test.mjs#L132) | — | — | 待测 |
| 30 | M15 企业知识库 | `15/search` | [林夏在本机知识库查退货一词能命中哪些原文位置？](../../tests/goals-resources.test.mjs#L109) | — | — | 待测 |
| 31 | M15 企业知识库 | `15/excerpts` | [将这次本机知识问答和第一条引文整理成文档《退货问答》。](../../tests/goals-resources.test.mjs#L114) | — | — | 待测 |
| 32 | M15 企业知识库 | `15/answer` | [请林夏的模型根据本机知识库第一条退货依据回答问题并标注出处。](../../tests/goals-resources.test.mjs#L112) | — | — | 待测 |
| 33 | M16 智能会议 | `16/comment` | [在复盘会的交付时间议题里补一句我的意见，截止日期提前到周四。](../../tests/goals-management.test.mjs#L85) | 1/1 | 1/2 | 页面收到结果 |
| 34 | M16 智能会议 | `16/speak` | [请小林在复盘会的交付时间议题上作一次提案发言。](../../tests/goals-management.test.mjs#L92) | 1/1 | 2/4 | 页面收到结果 |
| 35 | M16 智能会议 | `16/assign` | [复盘会决定周四复核，把交付时间的决议作为执行清单交给小林。](../../tests/goals-management.test.mjs#L94) | 0/1 | 1/4 | 页面收到结果 |
| 36 | M16 智能会议 | `16/minutes` | [下载复盘会的原始会议纪要。](../../tests/goals-management.test.mjs#L97) | — | 2/4 | 页面收到结果 |
| 37 | M16 智能会议 | `16/remove` | [删除复盘会，已经交办的工作继续保留。](../../tests/goals-management.test.mjs#L99) | — | 1/3 | 页面收到结果 |
| 38 | M17 人才管理 | `17/interview` | [看看候选人的面试回答，让他们根据材料试岗整理延期风险。](../../tests/goals-management.test.mjs#L107) | 1/1 | 1/2 | 页面收到结果 |
| 39 | M17 人才管理 | `17/onboard` | [把面试候选人初晴录用为内容部策划，面试评分给四分。](../../tests/goals-management.test.mjs#L109) | 1/1 | 1/1 | 页面收到结果 |
| 40 | M17 人才管理 | `17/career` | [查询初晴的职级、成长记录和可用课程。](../../tests/goals-management.test.mjs#L113) | 1/1 | 1/1 | 页面收到结果 |
| 41 | M17 人才管理 | `17/train` | [培训初晴，让她采用分析型工作风格。](../../tests/goals-management.test.mjs#L114) | 1/1 | 1/1 | 页面收到结果 |
| 42 | M17 人才管理 | `17/promote` | [给初晴晋升一个职级。](../../tests/goals-management.test.mjs#L115) | 1/1 | 1/1 | 页面收到结果 |
| 43 | M18 专业办公 | `18/preview` | [直接在浏览器里预览我上传的 PDF 手册，不用导入。](../../tests/goals-projects.test.mjs#L109) | — | — | 待测 |
| 44 | M18 专业办公 | `18/rotate` | [将上传的办公图片顺时针旋转九十度，下载一份新图片。](../../tests/goals-projects.test.mjs#L133) | — | — | 待测 |
| 45 | M18 专业办公 | `18/print` | [请将办公文件《任务留档》第一稿送到系统打印对话框。](../../tests/goals-projects.test.mjs#L90) | — | — | 待测 |
| 46 | M18 专业办公 | `18/duplicate` | [把办公文件《报价》第一稿另存为独立副本《初始报价》，不要复制批注。](../../tests/goals-projects.test.mjs#L39) | — | — | 待测 |
| 47 | M18 专业办公 | `18/assign` | [把办公文档《报价》第一稿交给小满，让她核对原报价。](../../tests/goals-projects.test.mjs#L45) | — | — | 待测 |
| 48 | M18 专业办公 | `18/list` | [列出专业办公里已有的文件和能复制进来的工作单材料。](../../tests/goals-projects.test.mjs#L74) | — | — | 待测 |
| 49 | M18 专业办公 | `18/read` | [请只在对话里给我看办公文档《报价》第一稿和这版批注。](../../tests/goals-projects.test.mjs#L26) | — | — | 待测 |
| 50 | M18 专业办公 | `18/history` | [查一下办公文档《报价》有哪些历史版本，批注解决了吗？](../../tests/goals-projects.test.mjs#L36) | — | — | 待测 |
| 51 | M18 专业办公 | `18/import` | [把我附上的报价文本导入公司专业办公，保留可编辑版本。](../../tests/goals-projects.test.mjs#L16) | — | — | 待测 |
| 52 | M18 专业办公 | `18/copy` | [把这份已完成的本地工作单材料复制成新办公文件《任务留档》。](../../tests/goals-projects.test.mjs#L78) | — | — | 待测 |
| 53 | M18 专业办公 | `18/save` | [新建办公表格《账目》，金额这一列依次填 12、8，最后一格用公式求和。](../../tests/goals-projects.test.mjs#L60) | — | — | 待测 |
| 54 | M18 专业办公 | `18/replace` | [把办公文件《报价》第一稿里的 36 全部替换成 28。](../../tests/goals-projects.test.mjs#L30) | — | — | 待测 |
| 55 | M18 专业办公 | `18/restore` | [请将《报价》的第一稿恢复为当前办公文件的新版本，保留第二稿。](../../tests/goals-projects.test.mjs#L34) | — | — | 待测 |
| 56 | M18 专业办公 | `18/comment` | [在办公文档《报价》第一稿给小满批注“核对金额”。](../../tests/goals-projects.test.mjs#L21) | — | — | 待测 |
| 57 | M18 专业办公 | `18/resolve` | [《报价》里给小满的金额批注已处理，请标记解决。](../../tests/goals-projects.test.mjs#L32) | — | — | 待测 |
| 58 | M18 专业办公 | `18/meeting` | [把《报价》最新办公稿带入新会议“定价会”，请小满和林夏讨论“最终金额”。](../../tests/goals-projects.test.mjs#L55) | — | — | 待测 |
| 59 | M18 专业办公 | `18/knowledge` | [把办公文件《报价》第一稿收录进本机知识库，只授权小满。](../../tests/goals-projects.test.mjs#L51) | — | — | 待测 |
| 60 | M18 专业办公 | `18/export` | [导出《账目》第一版为带计算结果的 Markdown 文件。](../../tests/goals-projects.test.mjs#L64) | — | — | 待测 |
| 61 | M19 经营分析 | `19/summary` | [汇总公司经营表现并列出能关联收支的工作。](../../tests/goals-management.test.mjs#L126) | 0/1 | 2/2 | 页面收到结果 |
| 62 | M19 经营分析 | `19/link` | [把今天的三点二五美元设计费支出关联到这项在办任务。](../../tests/goals-management.test.mjs#L128) | — | 1/3 | 页面收到结果 |
| 63 | M19 经营分析 | `19/export` | [把全部经营分析报告导出为表格。](../../tests/goals-management.test.mjs#L132) | — | 1/1 | 页面收到结果 |
| 64 | M20 员工生活 | `20/calendar` | [查查林夏今天的生活日历和同事关系](../../tests/goals-org.test.mjs#L16) | — | 1/1 | 页面收到结果 |
| 65 | M20 员工生活 | `20/preferences` | [把林夏生日改成二月二十九日，生活偏好选安静](../../tests/goals-org.test.mjs#L15) | 0/2 | 1/1 | 页面收到结果 |
| 66 | M20 员工生活 | `20/interact` | [让小满在林夏今天最后一项日常活动中给她留个便条](../../tests/goals-org.test.mjs#L18) | — | 1/1 | 页面收到结果 |
| 67 | M21 公司扩张 | `21/list` | [查一下办公楼层、房间用途和来访名单](../../tests/goals-org.test.mjs#L29) | — | 1/1 | 页面收到结果 |
| 68 | M21 公司扩张 | `21/add` | [公司再启用一层楼，取名研习部](../../tests/goals-org.test.mjs#L22) | — | 4/7 | 页面收到结果 |
| 69 | M21 公司扩张 | `21/rename` | [把二楼改名为进修中心](../../tests/goals-org.test.mjs#L25) | — | 2/2 | 页面收到结果 |
| 70 | M21 公司扩张 | `21/decorate` | [把二楼装修成潮汐主题](../../tests/goals-org.test.mjs#L26) | — | 2/2 | 页面收到结果 |
| 71 | M21 公司扩张 | `21/fit` | [二楼的第四间房改成培训室](../../tests/goals-org.test.mjs#L27) | — | 3/4 | 页面收到结果 |
| 72 | M21 公司扩张 | `21/remove` | [二楼没有访客了，请关闭这一层](../../tests/goals-org.test.mjs#L47) | — | 1/1 | 页面收到结果 |
| 73 | M21 公司扩张 | `21/visit` | [给林夏登记到访二楼第四间培训室](../../tests/goals-org.test.mjs#L28)<br>[让林夏到二楼图书馆登记来访](../../tests/goals-org.test.mjs#L37)<br>[登记林夏到访二楼机房](../../tests/goals-org.test.mjs#L42) | — | 7/7 | 页面收到结果 |
| 74 | M21 公司扩张 | `21/leave` | [结束林夏这次楼上培训室的来访](../../tests/goals-org.test.mjs#L35)<br>[结束林夏的图书馆来访](../../tests/goals-org.test.mjs#L41)<br>[把林夏的机房来访登记为已结束](../../tests/goals-org.test.mjs#L46) | — | 5/5 | 页面收到结果 |
| 75 | M21 公司扩张 | `21/train` | [让正在培训室的林夏参加分析型工作风格训练](../../tests/goals-org.test.mjs#L33) | — | 1/3 | 页面收到结果 |
| 76 | M21 公司扩张 | `21/search` | [让来访的林夏在图书馆查阅退款规定](../../tests/goals-org.test.mjs#L38) | — | 1/2 | 页面收到结果 |
| 77 | M21 公司扩张 | `21/tools` | [在机房帮来访的林夏核对当前能用的工具和模型](../../tests/goals-org.test.mjs#L43) | — | 1/2 | 页面收到结果 |
| 78 | M22 云端同步 | `22/handoffs` | [列出可跨设备交接的原单和本账号已分享的工单](../../tests/goals-org.test.mjs#L380) | — | — | 待测 |
| 79 | M22 云端同步 | `22/share` | [把开放日预约工单分享给我在同步站登录的其他设备](../../tests/goals-org.test.mjs#L384) | — | — | 待测 |
| 80 | M22 云端同步 | `22/unshare` | [撤销开放日原单的设备交接授权，保留原单](../../tests/goals-org.test.mjs#L398) | — | — | 待测 |
| 81 | M22 云端同步 | `22/handoff` | [查看已分享的跨设备预约交接单的当前进展和结果](../../tests/goals-org.test.mjs#L396) | — | — | 待测 |
| 82 | M22 云端同步 | `22/evidence` | [给跨设备交接的预约单补料，开放日定在周三](../../tests/goals-org.test.mjs#L386) | — | — | 待测 |
| 83 | M22 云端同步 | `22/approve` | [批准交接单上这一次预约工具调用](../../tests/goals-org.test.mjs#L392) | — | — | 待测 |
| 84 | M22 云端同步 | `22/status` | [查一下同步站是否可用、当前有无登录](../../tests/goals-org.test.mjs#L139) | — | — | 待测 |
| 85 | M22 云端同步 | `22/station` | [让我核验这个同步站的连接码](../../tests/goals-org.test.mjs#L141) | — | — | 待测 |
| 86 | M22 云端同步 | `22/register` | [用授权栏的凭据在同步站注册账号，设备名为甲机](../../tests/goals-org.test.mjs#L143)<br>[用凭据栏新建一个同步站账号](../../tests/goals-org.test.mjs#L196)<br>[在同步站给授权栏里的账号完成注册和登录](../../tests/goals-org.test.mjs#L220)<br>[按授权资料注册并登录同步站](../../tests/goals-org.test.mjs#L337)<br>[在同步站注册本次设备交接使用的账号](../../tests/goals-org.test.mjs#L379) | — | — | 待测 |
| 87 | M22 云端同步 | `22/login` | [用已授权的账号登录同步站，设备名为一号机](../../tests/goals-org.test.mjs#L146)<br>[用授权栏指定的另一账号登录同步站](../../tests/goals-org.test.mjs#L224) | — | — | 待测 |
| 88 | M22 云端同步 | `22/logout` | [退出当前同步站账号](../../tests/goals-org.test.mjs#L145)<br>[注销这台电脑上的同步站登录会话](../../tests/goals-org.test.mjs#L179)<br>[退出云端同步账号](../../tests/goals-org.test.mjs#L211)<br>[请退出当前云端账号](../../tests/goals-org.test.mjs#L222)<br>[从同步站退出本次登录](../../tests/goals-org.test.mjs#L278)<br>[退出同步站的登录账号](../../tests/goals-org.test.mjs#L332)<br>[退出这个同步账号](../../tests/goals-org.test.mjs#L374)<br>[登出设备交接使用的同步站账号](../../tests/goals-org.test.mjs#L401) | — | — | 待测 |
| 89 | M22 云端同步 | `22/devices` | [帮我检查哪些设备登录了这个同步账号](../../tests/goals-org.test.mjs#L148) | — | — | 待测 |
| 90 | M22 云端同步 | `22/disconnect` | [撤销备用机在同步站的登录](../../tests/goals-org.test.mjs#L151) | — | — | 待测 |
| 91 | M22 云端同步 | `22/list` | [列出我的同步站公司快照目录](../../tests/goals-org.test.mjs#L155) | — | — | 待测 |
| 92 | M22 云端同步 | `22/history` | [查合成组织在同步站的历史快照版本](../../tests/goals-org.test.mjs#L172) | — | — | 待测 |
| 93 | M22 云端同步 | `22/export` | [下载一份当前公司的脱敏同步副本](../../tests/goals-org.test.mjs#L164) | — | — | 待测 |
| 94 | M22 云端同步 | `22/push` | [把当前公司资料作为快照上传到本人的云端同步站](../../tests/goals-org.test.mjs#L154) | — | — | 待测 |
| 95 | M22 云端同步 | `22/pull` | [从同步站拉取合成组织的历史第一版作为本机副本](../../tests/goals-org.test.mjs#L177) | — | — | 待测 |
| 96 | M22 云端同步 | `22/merge` | [把云端比本机更新的公司快照合并到独立副本中](../../tests/goals-org.test.mjs#L175) | — | — | 待测 |
| 97 | M22 云端同步 | `22/inspect` | [查看第一版云端快照的巡检状态](../../tests/goals-org.test.mjs#L162) | — | — | 待测 |
| 98 | M22 云端同步 | `22/queue` | [为合成组织的第一版云端快照安排一分钟后巡检](../../tests/goals-org.test.mjs#L159) | — | — | 待测 |
| 99 | M22 云端同步 | `22/cancel` | [取消刚安排的云端快照巡检](../../tests/goals-org.test.mjs#L161) | — | — | 待测 |
| 100 | M23 公司间协作 | `23/list` | [列出本公司的日期核查合同及其报价](../../tests/goals-org.test.mjs#L84) | — | — | 待测 |
| 101 | M23 公司间协作 | `23/post` | [给合作公司文社发一份试约稿需求，约一篇预告](../../tests/goals-org.test.mjs#L76)<br>[向文社发布一条日期核查的公司间协作需求](../../tests/goals-org.test.mjs#L79) | — | — | 待测 |
| 102 | M23 公司间协作 | `23/quote` | [作为承接方给日期核查合同报价十二美元，周三交稿](../../tests/goals-org.test.mjs#L82) | — | — | 待测 |
| 103 | M23 公司间协作 | `23/sign` | [接受文社的报价，签下日期核查合同](../../tests/goals-org.test.mjs#L86) | — | — | 待测 |
| 104 | M23 公司间协作 | `23/close` | [撤回发给文社尚未签约的试约稿需求](../../tests/goals-org.test.mjs#L77) | — | — | 待测 |
| 105 | M23 公司间协作 | `23/grant` | [把排期资料临时授权给日期核查合同的承接方五分钟](../../tests/goals-org.test.mjs#L88)<br>[为日期核查合同重新授予五分钟的排期摘录权](../../tests/goals-org.test.mjs#L92) | — | — | 待测 |
| 106 | M23 公司间协作 | `23/revoke` | [撤销文社这份合同的临时资料权限](../../tests/goals-org.test.mjs#L90) | — | — | 待测 |
| 107 | M23 公司间协作 | `23/extract` | [请承接方第一位员工临时摘录委托方授权的排期资料，先别交稿](../../tests/goals-org.test.mjs#L95) | — | — | 待测 |
| 108 | M23 公司间协作 | `23/deliver` | [给日期核查合同交自撰第二稿，内容是文社出品，本周三下午五点交稿。](../../tests/goals-org.test.mjs#L103) | — | — | 待测 |
| 109 | M23 公司间协作 | `23/deliverExtract` | [由承接方第一位员工按合同授权的排期内容摘录并提交第一稿](../../tests/goals-org.test.mjs#L98) | — | — | 待测 |
| 110 | M23 公司间协作 | `23/review` | [退回日期核查合同的第一稿，要求补上署名](../../tests/goals-org.test.mjs#L100)<br>[我方验收通过日期核查合同的第二稿](../../tests/goals-org.test.mjs#L105) | — | — | 待测 |
| 111 | M23 公司间协作 | `23/transfer` | [把日期核查合同已验收的第二稿转成办公文档](../../tests/goals-org.test.mjs#L109) | — | — | 待测 |
| 112 | M23 公司间协作 | `23/download` | [下载日期核查的公司间合同，包括历次交稿和退回意见](../../tests/goals-org.test.mjs#L111) | — | — | 待测 |
| 113 | M24 员工与技能 | `24/list` | [列出商店里的候选员工与技能模板，顺便看看空工位](../../tests/goals-org.test.mjs#L54) | 2/2 | 1/2 | 页面收到结果 |
| 114 | M24 员工与技能 | `24/hire` | [按商店里鹿遥的品牌策划员工模板录用小叶](../../tests/goals-org.test.mjs#L58) | 0/1 | 1/5 | 页面收到结果 |
| 115 | M24 员工与技能 | `24/install` | [安装商店里的需求澄清单技能模板，暂时不授权](../../tests/goals-org.test.mjs#L56) | 1/2 | 1/1 | 页面收到结果 |
| 116 | M25 行业模板 | `25/list` | [展示可以用来开公司的行业模板和首单示例](../../tests/goals-org.test.mjs#L60) | — | 1/1 | 页面收到结果 |
| 117 | M25 行业模板 | `25/switch` | [把当前本机公司切换到青禾](../../tests/goals-org.test.mjs#L66) | — | 1/1 | 页面收到结果 |
| 118 | M25 行业模板 | `25/create` | [按软件行业模板新建一家名叫青禾的本机公司](../../tests/goals-org.test.mjs#L62)<br>[用内容行业模板另开一家本机公司，叫文社](../../tests/goals-org.test.mjs#L72) | — | 1/1 | 页面收到结果 |
| 119 | M26 工作复盘 | `26/list` | [查一下哪些本地工作单和文章项目已有交付可做复盘。](../../tests/goals-projects.test.mjs#L143) | — | — | 待测 |
| 120 | M26 工作复盘 | `26/replay` | [复盘刚才那份已验收工作单，回看分工和每一次版本变化。](../../tests/goals-projects.test.mjs#L148) | — | — | 待测 |
| 121 | M26 工作复盘 | `26/detail` | [把工作单复盘里第一件事的原始依据和正文单独展示给我。](../../tests/goals-projects.test.mjs#L151) | — | — | 待测 |
| 122 | M26 工作复盘 | `26/record` | [保存这份已验收工作单的复盘，命名为质检流程。下次先核对来源再核对合计，交稿前查清客户引语授权。](../../tests/goals-projects.test.mjs#L158) | — | — | 待测 |
| 123 | M26 工作复盘 | `26/transfer` | [把质检流程复盘里的验收步骤转成所属部门的流程，不要带改进意见。](../../tests/goals-projects.test.mjs#L165) | — | — | 待测 |
| 124 | M26 工作复盘 | `26/export` | [把质检流程这份工作复盘下载给我，带上改进意见和验收清单。](../../tests/goals-projects.test.mjs#L163) | — | — | 待测 |
| 125 | M27 部门流程 | `27/list` | [帮我查查内容部有哪些流程，包含已经停用的。](../../tests/goals-projects.test.mjs#L170) | — | — | 待测 |
| 126 | M27 部门流程 | `27/inspect` | [查质检流程第一版的步骤，以及关联工作单的自查进度。](../../tests/goals-projects.test.mjs#L175) | — | — | 待测 |
| 127 | M27 部门流程 | `27/save` | [修订部门的质检流程，在原来两项后增加核对日期并保存新版。](../../tests/goals-projects.test.mjs#L178) | — | — | 待测 |
| 128 | M27 部门流程 | `27/disable` | [停用第二版质检流程，原先的自查记录要保留。](../../tests/goals-projects.test.mjs#L182) | — | — | 待测 |
| 129 | M27 部门流程 | `27/attach` | [把质检流程的第一版绑定到刚才那份团队交付工作单上。](../../tests/goals-projects.test.mjs#L172) | — | — | 待测 |
| 130 | M27 部门流程 | `27/check` | [将这份工作单自查清单的第二项勾为完成。](../../tests/goals-projects.test.mjs#L174) | — | — | 待测 |
| 131 | M30 模型验收 | `30/inspect` | [查看林夏的模型验收、可用额度和调用记录。](../../tests/goals-execution.test.mjs#L50) | — | 1/1 | 页面收到结果 |
| 132 | M30 模型验收 | `30/export` | [把林夏最近十笔模型调用的脱敏回执下载下来。](../../tests/goals-execution.test.mjs#L52) | — | 1/1 | 页面收到结果 |
| 133 | M30 模型验收 | `30/test` | [请为林夏执行一次模型验收，用通知写稿的固定样例。](../../tests/goals-execution.test.mjs#L46) | — | 1/2 | 页面收到结果 |
| 134 | M33 模型中心 | `33/routes` | [估算输入一千、输出两千个词元的调用费用并推荐模型。](../../tests/goals-execution.test.mjs#L81) | — | 1/2 | 页面收到结果 |
| 135 | M33 模型中心 | `33/connections` | [列出本机能管理的模型连接、协议和单价。](../../tests/goals-execution.test.mjs#L72) | — | 1/1 | 页面收到结果 |
| 136 | M33 模型中心 | `33/update` | [把已有演示模型的输入和输出报价改成每百万一美元和三美元。](../../tests/goals-execution.test.mjs#L75) | — | 1/1 | 页面收到结果 |
| 137 | M33 模型中心 | `33/connect` | [为本机新增演示模型连接，用我授权栏里的密钥连接示例代理的默认模型。](../../tests/goals-execution.test.mjs#L69) | — | 1/1 | 页面收到结果 |
| 138 | M34 长期记忆 | `34/search` | [替林夏检索长期记忆里和退货相关的记录。](../../tests/goals-resources.test.mjs#L155) | — | — | 待测 |
| 139 | M34 长期记忆 | `34/ledger` | [看林夏的长期记忆台账，包括停用和过期的条目。](../../tests/goals-resources.test.mjs#L163) | — | — | 待测 |
| 140 | M34 长期记忆 | `34/read` | [仅向我展示林夏刚保存的长期记忆《新款说明》的全文。](../../tests/goals-resources.test.mjs#L157) | — | — | 待测 |
| 141 | M34 长期记忆 | `34/candidates` | [从林夏已验收的工作里提取可保存为长期记忆的候选。](../../tests/goals-resources.test.mjs#L141) | — | — | 待测 |
| 142 | M34 长期记忆 | `34/accept` | [采纳首条候选为林夏本人的长期记忆，保留三十天。](../../tests/goals-resources.test.mjs#L142) | — | — | 待测 |
| 143 | M34 长期记忆 | `34/ignore` | [忽略林夏第一条长期记忆候选，不要保存内容。](../../tests/goals-resources.test.mjs#L148) | — | — | 待测 |
| 144 | M34 长期记忆 | `34/save` | [将新款说明写入林夏的长期记忆，共享给全公司并保留九十天。](../../tests/goals-resources.test.mjs#L151) | — | — | 待测 |
| 145 | M34 长期记忆 | `34/retire` | [停用林夏的长期记忆《新款说明》，保留停用记录。](../../tests/goals-resources.test.mjs#L162) | — | — | 待测 |
| 146 | M34 长期记忆 | `34/extract` | [把林夏共享的长期记忆《新款说明》摘录成独立文档《售后须知》。](../../tests/goals-resources.test.mjs#L160) | — | — | 待测 |
| 147 | M35 自主调度 | `35/priorities` | [把自主调度待办按紧急程度排个序。](../../tests/goals-management.test.mjs#L64) | 0/1 | 1/4 | 页面收到结果 |
| 148 | M35 自主调度 | `35/watch` | [让林夏每天九点巡检一次值班异常。](../../tests/goals-management.test.mjs#L66) | — | 1/1 | 页面收到结果 |
| 149 | M35 自主调度 | `35/schedule` | [按这份资料给林夏安排一单本部门的本地摘录调度，列出行动、要点和风险。](../../tests/goals-management.test.mjs#L68) | — | 1/3 | 页面收到结果 |
| 150 | M36 网页调研 | `36/sites` | [这次网页调研允许参考哪些公开站点？](../../tests/goals-resources.test.mjs#L60) | — | — | 待测 |
| 151 | M36 网页调研 | `36/read` | [网页调研先读取产品页 https://catalog.example.org/info](../../tests/goals-resources.test.mjs#L61) | — | — | 待测 |
| 152 | M36 网页调研 | `36/history` | [调研最近十分钟读了哪些页面？](../../tests/goals-resources.test.mjs#L63)<br>[列出本次调研已授权的页面快照。](../../tests/goals-resources.test.mjs#L69)<br>[调研页面访问记录里还剩什么？](../../tests/goals-resources.test.mjs#L86) | — | — | 待测 |
| 153 | M36 网页调研 | `36/links` | [列出调研资料页上的链接标题，先不要访问。](../../tests/goals-resources.test.mjs#L64) | — | — | 待测 |
| 154 | M36 网页调研 | `36/follow` | [继续这次网页调研，沿着团队报价表链接读取价格。](../../tests/goals-resources.test.mjs#L66) | — | — | 待测 |
| 155 | M36 网页调研 | `36/collect` | [把调研报价页第一行摘录为带网页来源的办公文档《报价》。](../../tests/goals-resources.test.mjs#L70) | — | — | 待测 |
| 156 | M36 网页调研 | `36/clear` | [清空本次网页调研留下的页面快照。](../../tests/goals-resources.test.mjs#L84) | — | — | 待测 |
| 157 | M38 混合检索 | `38/search` | [按刚才的向量排序查看林夏的退货混合检索命中项。](../../tests/goals-resources.test.mjs#L121) | — | — | 待测 |
| 158 | M38 混合检索 | `38/extract` | [把混合检索排名第一的退货结果摘引到《售后条款》。](../../tests/goals-resources.test.mjs#L123) | — | — | 待测 |
| 159 | M38 混合检索 | `38/embed` | [在混合检索中用本机向量服务为林夏的退货问题排序。](../../tests/goals-resources.test.mjs#L118) | — | — | 待测 |
| 160 | M39 代码沙箱 | `39/syntax` | [本地虚拟文件沙箱有哪些语言指令、步数限制和汇总示例？](../../tests/goals-execution.test.mjs#L89) | — | 1/3 | 页面收到结果 |
| 161 | M39 代码沙箱 | `39/draft` | [请林夏先起草本地虚拟文件沙箱的汇总程序，不运行。](../../tests/goals-execution.test.mjs#L92) | — | 0/3 | 待复验 |
| 162 | M39 代码沙箱 | `39/run` | [让林夏把刚起草的程序在虚拟文件沙箱实际运行，把输出保存为摘要。](../../tests/goals-execution.test.mjs#L94) | — | 0/3 | 待复验 |
| 163 | M40 云端任务 | `40/list` | [查询云端任务列表和开放日工作的状态](../../tests/goals-org.test.mjs#L198) | — | — | 待测 |
| 164 | M40 云端任务 | `40/create` | [把开放日摘录放到云端任务队列，一小时后开始](../../tests/goals-org.test.mjs#L197)<br>[立即让云端任务摘录开放日资料，林夏负责周三下午的开放日接待。](../../tests/goals-org.test.mjs#L204) | — | — | 待测 |
| 165 | M40 云端任务 | `40/document` | [把已完成的开放日云端任务稿另存为本公司办公文档](../../tests/goals-org.test.mjs#L206) | — | — | 待测 |
| 166 | M40 云端任务 | `40/stop` | [停止尚未运行的开放日云任务](../../tests/goals-org.test.mjs#L200) | — | — | 待测 |
| 167 | M40 云端任务 | `40/delete` | [从云端任务记录里删除已停止的开放日工作](../../tests/goals-org.test.mjs#L202) | — | — | 待测 |
| 168 | M40 云端任务 | `40/download` | [下载开放日云任务交付的原稿](../../tests/goals-org.test.mjs#L209) | — | — | 待测 |
| 169 | M41 多人协作 | `41/list` | [查当前账号的多人协作单和协作邀请](../../tests/goals-org.test.mjs#L232) | — | — | 待测 |
| 170 | M41 多人协作 | `41/inspect` | [查看开放日协作单的版本、稿次和当前成员](../../tests/goals-org.test.mjs#L234)<br>[给我看开放日协作单的讨论记录](../../tests/goals-org.test.mjs#L255) | — | — | 待测 |
| 171 | M41 多人协作 | `41/create` | [发起多人协作工作单，主题是开放日，整理林夏周三下午的接待安排](../../tests/goals-org.test.mjs#L231) | — | — | 待测 |
| 172 | M41 多人协作 | `41/join` | [接受新的开放日协作单编辑邀请](../../tests/goals-org.test.mjs#L250) | — | — | 待测 |
| 173 | M41 多人协作 | `41/decline` | [拒绝收到的开放日工作单协作邀请](../../tests/goals-org.test.mjs#L245) | — | — | 待测 |
| 174 | M41 多人协作 | `41/invite` | [邀请沙盒乙作为编辑加入开放日多人协作单](../../tests/goals-org.test.mjs#L237) | — | — | 待测 |
| 175 | M41 多人协作 | `41/cancelInvite` | [撤销刚发给沙盒乙的开放日协作单邀请](../../tests/goals-org.test.mjs#L241) | — | — | 待测 |
| 176 | M41 多人协作 | `41/revoke` | [移除开放日协作单的成员沙盒乙](../../tests/goals-org.test.mjs#L274) | — | — | 待测 |
| 177 | M41 多人协作 | `41/assign` | [把开放日协作单指派给编辑沙盒乙](../../tests/goals-org.test.mjs#L253) | — | — | 待测 |
| 178 | M41 多人协作 | `41/comment` | [给协作单加条评论，提醒成员核对开放日期](../../tests/goals-org.test.mjs#L254) | — | — | 待测 |
| 179 | M41 多人协作 | `41/submit` | [以编辑身份给协作单提交第一稿，写周三开放](../../tests/goals-org.test.mjs#L257) | — | — | 待测 |
| 180 | M41 多人协作 | `41/approve` | [确认验收通过开放日多人协作单的新稿](../../tests/goals-org.test.mjs#L267) | — | — | 待测 |
| 181 | M41 多人协作 | `41/return` | [退回开放日多人协作稿，要求补上接待人](../../tests/goals-org.test.mjs#L260) | — | — | 待测 |
| 182 | M41 多人协作 | `41/delete` | [永久删除这份已办完的多人协作单和历史讨论](../../tests/goals-org.test.mjs#L276) | — | — | 待测 |
| 183 | M41 多人协作 | `41/extract` | [把开放日协作单的原材料单独交云端摘录，先不交稿](../../tests/goals-org.test.mjs#L262) | — | — | 待测 |
| 184 | M41 多人协作 | `41/submitJob` | [把刚完成的同源云端摘录交回开放日协作单作为第二稿](../../tests/goals-org.test.mjs#L264) | — | — | 待测 |
| 185 | M41 多人协作 | `41/document` | [把协作单验收稿转入我公司的办公文档](../../tests/goals-org.test.mjs#L269) | — | — | 待测 |
| 186 | M41 多人协作 | `41/download` | [下载开放日多人协作单已验收的稿件](../../tests/goals-org.test.mjs#L272) | — | — | 待测 |
| 187 | M42 消息中心 | `42/list` | [帮我查当前消息中心的未读消息。](../../tests/goals-workplace.test.mjs#L101) | — | — | 待测 |
| 188 | M42 消息中心 | `42/mark` | [把刚才这条等待补料的消息标成已读。](../../tests/goals-workplace.test.mjs#L103) | — | — | 待测 |
| 189 | M42 消息中心 | `42/notify` | [在当前浏览器页面开启系统消息提醒。](../../tests/goals-workplace.test.mjs#L105) | — | — | 待测 |
| 190 | M42 消息中心 | `42/sync` | [从当前云端账号刷新一次消息中心。](../../tests/goals-workplace.test.mjs#L107) | — | — | 待测 |
| 191 | M43 自主规划 | `43/candidates` | [查询本机原文规划的步骤、候选人和复盘规则。](../../tests/goals-execution.test.mjs#L131) | — | 1/1 | 页面收到结果 |
| 192 | M43 自主规划 | `43/run` | [请把材料按本地原文规划执行一步。](../../tests/goals-execution.test.mjs#L133)<br>[把刚才的本地原文计划继续执行到完成。](../../tests/goals-execution.test.mjs#L136) | — | 0/8 | 待复验 |
| 193 | M43 自主规划 | `43/status` | [查看本次对话里刚才原文规划的进度和补料需求。](../../tests/goals-execution.test.mjs#L134) | — | 0/4 | 待复验 |
| 194 | M44 代码运行 | `44/environment` | [查看隔离容器的 Python 运行环境及可用离线包。](../../tests/goals-execution.test.mjs#L115) | — | — | 待测 |
| 195 | M44 代码运行 | `44/run` | [在隔离容器内用 Python 算四加五，结果保存到公司文档。](../../tests/goals-execution.test.mjs#L117) | — | — | 待测 |
| 196 | M45 浏览器助手 | `45/sites` | [浏览器助手获准访问哪些公开静态站点？](../../tests/goals-browsing.test.mjs#L46) | — | — | 待测 |
| 197 | M45 浏览器助手 | `45/open` | [请用静态浏览器访问公开页面 https://catalog.example.org/catalog](../../tests/goals-browsing.test.mjs#L47) | — | — | 待测 |
| 198 | M45 浏览器助手 | `45/history` | [查看静态浏览器在本次对话留下的网页快照及表格数量。](../../tests/goals-browsing.test.mjs#L49) | — | — | 待测 |
| 199 | M45 浏览器助手 | `45/links` | [帮我找出展厅目录网页快照里的同站链接。](../../tests/goals-browsing.test.mjs#L52) | — | — | 待测 |
| 200 | M45 浏览器助手 | `45/forms` | [页面上有哪些可以安全提交的公开查询表单？](../../tests/goals-browsing.test.mjs#L54) | — | — | 待测 |
| 201 | M45 浏览器助手 | `45/next` | [推荐一下从目录的哪张表能提取所有余位数据，先别保存。](../../tests/goals-browsing.test.mjs#L56) | — | — | 待测 |
| 202 | M45 浏览器助手 | `45/follow` | [请从目录快照跟随“查看展厅”的同源链接。](../../tests/goals-browsing.test.mjs#L58) | — | — | 待测 |
| 203 | M45 浏览器助手 | `45/submit` | [在目录的公开查询表单里填入 room 并提交。](../../tests/goals-browsing.test.mjs#L60) | — | — | 待测 |
| 204 | M45 浏览器助手 | `45/extract` | [将目录快照首张表的第二行提取到办公文档《展厅余位》。](../../tests/goals-browsing.test.mjs#L62) | — | — | 待测 |
| 205 | M46 技能进化 | `46/versions` | [列出全公司技能进化的分工规则历史版本和生效版本。](../../tests/goals-resources.test.mjs#L176) | — | — | 待测 |
| 206 | M46 技能进化 | `46/evidence` | [根据下次交稿补齐负责人和期限的反馈，为全公司分工规则提取候选依据。](../../tests/goals-resources.test.mjs#L170) | — | — | 待测 |
| 207 | M46 技能进化 | `46/compare` | [先用示例比较刚才这项候选分工规则启用前后的效果。](../../tests/goals-resources.test.mjs#L172) | — | — | 待测 |
| 208 | M46 技能进化 | `46/publish` | [在全公司发布刚才比较过的第一条分工规则。](../../tests/goals-resources.test.mjs#L175) | — | — | 待测 |
| 209 | M46 技能进化 | `46/switch` | [把全公司分工规则切换为停用状态。](../../tests/goals-resources.test.mjs#L179) | — | — | 待测 |
| 210 | M46 技能进化 | `46/forget` | [永久删除刚停用的全公司技能进化规则及历史版本。](../../tests/goals-resources.test.mjs#L181) | — | — | 待测 |
| 211 | M47 执行观测 | `47/report` | [查询本机执行轨迹的状态、用时与费用统计。](../../tests/goals-execution.test.mjs#L120)<br>[确认本机执行轨迹是否已经清空。](../../tests/goals-execution.test.mjs#L126) | — | 4/6 | 页面收到结果 |
| 212 | M47 执行观测 | `47/export` | [把脱敏的执行链路报告导出到本机。](../../tests/goals-execution.test.mjs#L122) | — | 1/1 | 页面收到结果 |
| 213 | M47 执行观测 | `47/clear` | [清除本公司的本机执行轨迹，保留账本和工作。](../../tests/goals-execution.test.mjs#L124) | — | 3/3 | 页面收到结果 |
| 214 | M48 模型决策 | `48/candidates` | [列出可做本地规则决策简报的员工。](../../tests/goals-execution.test.mjs#L138) | — | 0/1 | 待复验 |
| 215 | M48 模型决策 | `48/run` | [用本地规则决策工具，根据这份原文制作决策简报。](../../tests/goals-execution.test.mjs#L139) | — | 0/1 | 待复验 |
| 216 | M49 动态浏览器 | `49/status` | [动态浏览器的匿名引擎是否可用，有哪些开放的站点？](../../tests/goals-browsing.test.mjs#L71) | — | — | 待测 |
| 217 | M49 动态浏览器 | `49/open` | [使用动态浏览器匿名打开 https://catalog.example.org/catalog](../../tests/goals-browsing.test.mjs#L74) | — | — | 待测 |
| 218 | M49 动态浏览器 | `49/controls` | [匿名动态页面现在有哪些控件可以用？](../../tests/goals-browsing.test.mjs#L75) | — | — | 待测 |
| 219 | M49 动态浏览器 | `49/step` | [用动态页面上的搜索框查询展厅。](../../tests/goals-browsing.test.mjs#L77) | — | — | 待测 |
| 220 | M49 动态浏览器 | `49/export` | [把匿名动态浏览器摘录导出为办公文档《展厅查询》。](../../tests/goals-browsing.test.mjs#L84) | — | — | 待测 |
| 221 | M49 动态浏览器 | `49/sites` | [本人可在哪些可信站点开专用登录窗口？](../../tests/goals-browsing.test.mjs#L86) | — | — | 待测 |
| 222 | M49 动态浏览器 | `49/window` | [为 https://catalog.example.org 开启本人专用窗口，登录由我完成。](../../tests/goals-browsing.test.mjs#L87) | — | — | 待测 |
| 223 | M49 动态浏览器 | `49/receive` | [先接收我在专用窗口下载的最新 CSV，只给我看。](../../tests/goals-browsing.test.mjs#L91) | — | — | 待测 |
| 224 | M49 动态浏览器 | `49/save` | [将专用窗口刚接收的 CSV 存成办公文档《展厅时段》。](../../tests/goals-browsing.test.mjs#L95) | — | — | 待测 |
| 225 | M49 动态浏览器 | `49/close` | [关闭动态浏览器的本人专用窗口并清除预览。](../../tests/goals-browsing.test.mjs#L97)<br>[关闭动态浏览器匿名会话。](../../tests/goals-browsing.test.mjs#L99) | — | — | 待测 |
| 226 | M50 持久工作区 | `50/list` | [列出公司持久工作区，以及默认工作区的历史版本和文件清单。](../../tests/goals-files.test.mjs#L60) | — | — | 待测 |
| 227 | M50 持久工作区 | `50/read` | [在这里给我显示默认工作区里的订单表原文。](../../tests/goals-files.test.mjs#L67) | — | — | 待测 |
| 228 | M50 持久工作区 | `50/create` | [为我新建一个叫春季备份的独立持久工作区。](../../tests/goals-files.test.mjs#L58) | — | — | 待测 |
| 229 | M50 持久工作区 | `50/save` | [把本次上传的订单表保存为默认持久工作区的输入文件。](../../tests/goals-files.test.mjs#L64) | — | — | 待测 |
| 230 | M50 持久工作区 | `50/remove` | [仅从默认工作区移除这份订单表，历史记录先保留。](../../tests/goals-files.test.mjs#L99) | — | — | 待测 |
| 231 | M50 持久工作区 | `50/erase` | [永久清空默认工作区，连同全部历史版本一起清除。](../../tests/goals-files.test.mjs#L102) | — | — | 待测 |
| 232 | M50 持久工作区 | `50/restore` | [把默认工作区的内容恢复到第一个历史版本。](../../tests/goals-files.test.mjs#L97) | — | — | 待测 |
| 233 | M50 持久工作区 | `50/summarize` | [汇总默认工作区的订单表第二列金额，把报告写回工作区。](../../tests/goals-files.test.mjs#L76) | — | — | 待测 |
| 234 | M50 持久工作区 | `50/download` | [把持久工作区刚生成的汇总报告下载给我。](../../tests/goals-files.test.mjs#L79) | — | — | 待测 |
| 235 | M50 持久工作区 | `50/assign` | [把默认工作区中的订单表交给小满，安排她核对费用。](../../tests/goals-files.test.mjs#L70) | — | — | 待测 |
| 236 | M50 持久工作区 | `50/environment` | [帮我看看持久工作区的 Python 隔离运行环境是否可用，有哪些离线包。](../../tests/goals-files.test.mjs#L82) | — | — | 待测 |
| 237 | M50 持久工作区 | `50/program` | [在默认工作区保存一份接收订单表、输出完成标记文件的 Python 运行配置，先别执行。](../../tests/goals-files.test.mjs#L84) | — | — | 待测 |
| 238 | M50 持久工作区 | `50/run` | [执行默认工作区保存的程序，只把 report.txt 归档到工作区。](../../tests/goals-files.test.mjs#L89) | — | — | 待测 |
| 239 | M51 团队通信 | `51/status` | [本地团队协商演练有哪些主管和候选协作人？](../../tests/goals-execution.test.mjs#L141) | — | 0/1 | 待复验 |
| 240 | M51 团队通信 | `51/suggest` | [让主管模型通过匿名候选序号推荐协商人选。](../../tests/goals-execution.test.mjs#L147) | — | 0/1 | 待复验 |
| 241 | M51 团队通信 | `51/run` | [请主管按给出的材料和人选开始本地协商演练，推进至交稿。](../../tests/goals-execution.test.mjs#L149) | — | 0/1 | 待复验 |
| 242 | M52 质量评估 | `52/review` | [对照原文做开放日简报质量核查，修复错误的余位合计后再验一遍。](../../tests/goals-projects.test.mjs#L191) | — | — | 待测 |
| 243 | M53 上下文引擎 | `53/compact` | [请给林夏压缩这份退货上下文，预算八十，保存文档《新款说明》。](../../tests/goals-resources.test.mjs#L188) | — | — | 待测 |
| 244 | M53 上下文引擎 | `53/clear` | [清空当前公司的上下文压缩缓存。](../../tests/goals-resources.test.mjs#L191) | — | — | 待测 |
| 245 | M54 企业记忆 | `54/list` | [列出林夏的企业记忆索引及其状态。](../../tests/goals-resources.test.mjs#L204) | — | — | 待测 |
| 246 | M54 企业记忆 | `54/index` | [为林夏的新款说明建立企业记忆索引。](../../tests/goals-resources.test.mjs#L196) | — | — | 待测 |
| 247 | M54 企业记忆 | `54/temporary` | [为林夏临时检索这份退货资料，不写入企业记忆索引。](../../tests/goals-resources.test.mjs#L193) | — | — | 待测 |
| 248 | M54 企业记忆 | `54/search` | [查林夏的企业记忆索引，哪些行与退货相关？](../../tests/goals-resources.test.mjs#L197) | — | — | 待测 |
| 249 | M54 企业记忆 | `54/extract` | [把林夏在企业记忆中召回的第一条退货依据展示给我核对。](../../tests/goals-resources.test.mjs#L200) | — | — | 待测 |
| 250 | M54 企业记忆 | `54/retire` | [撤回林夏这份企业记忆的内容，保留索引。](../../tests/goals-resources.test.mjs#L203) | — | — | 待测 |
| 251 | M55 插件中心 | `55/market` | [插件市场里有哪些内置插件和所需权限？](../../tests/goals-resources.test.mjs#L268) | — | — | 待测 |
| 252 | M55 插件中心 | `55/installed` | [查插件中心当前安装状态、版本及隔离记录数量。](../../tests/goals-resources.test.mjs#L271) | — | — | 待测 |
| 253 | M55 插件中心 | `55/install` | [从插件市场安装售后条款筛选插件。](../../tests/goals-resources.test.mjs#L270)<br>[用附上的声明清单更新售后条款筛选插件到新版。](../../tests/goals-resources.test.mjs#L286) | — | — | 待测 |
| 254 | M55 插件中心 | `55/rollback` | [将售后条款筛选插件还原到上个可用版本。](../../tests/goals-resources.test.mjs#L288) | — | — | 待测 |
| 255 | M55 插件中心 | `55/status` | [停用售后条款筛选插件，保留安装记录。](../../tests/goals-resources.test.mjs#L290) | — | — | 待测 |
| 256 | M55 插件中心 | `55/clear` | [清除插件中心的隔离记录，保留正常安装的插件。](../../tests/goals-resources.test.mjs#L292) | — | — | 待测 |
| 257 | M55 插件中心 | `55/export` | [请下载售后条款筛选插件的声明文件。](../../tests/goals-resources.test.mjs#L282) | — | — | 待测 |
| 258 | M55 插件中心 | `55/run` | [对退货说明运行售后条款筛选插件。](../../tests/goals-resources.test.mjs#L274) | — | — | 待测 |
| 259 | M56 可视化工作流 | `56/list` | [看看本机有哪些工作流模板，各自多少个节点。](../../tests/goals-projects.test.mjs#L217) | — | — | 待测 |
| 260 | M56 可视化工作流 | `56/plan` | [检查从输入到筛选含合计的行再到输出的工作流，告诉我节点分几层。](../../tests/goals-projects.test.mjs#L212) | — | — | 待测 |
| 261 | M56 可视化工作流 | `56/template` | [把这个只保留合计行的工作流保存为本机模板“提取合计”。](../../tests/goals-projects.test.mjs#L215) | — | — | 待测 |
| 262 | M56 可视化工作流 | `56/run` | [用提取合计模板实际处理这份账目，返回筛选出的文字。](../../tests/goals-projects.test.mjs#L219) | — | — | 待测 |
| 263 | M57 Agent 评测 | `57/grade` | [给送货简报按原句逐句评分，要求必须保留周五送货。](../../tests/goals-projects.test.mjs#L197) | — | — | 待测 |
| 264 | M57 Agent 评测 | `57/compare` | [用同一份送货试题比较目标检索和首两句摘录两种策略的表现。](../../tests/goals-projects.test.mjs#L202) | — | — | 待测 |
| 265 | M58 桌面操作 | `58/convert` | [请将“本周五完成排期。”转成名为排期的纯文本文件，写入公司桌面交付目录。](../../tests/goals-files.test.mjs#L112) | — | — | 待测 |
| 266 | M58 桌面操作 | `58/launch` | [在访达里定位刚写入桌面交付目录的排期文本文件。](../../tests/goals-files.test.mjs#L120) | — | — | 待测 |
| 267 | M58 桌面操作 | `58/list` | [只给我看看本公司桌面交付目录中的文件清单和大小。](../../tests/goals-files.test.mjs#L118) | — | — | 待测 |
| 268 | M58 桌面操作 | `58/read` | [将桌面交付目录里的排期文本文件读回，另存为办公文档。](../../tests/goals-files.test.mjs#L123) | — | — | 待测 |
| 269 | M59 企业组织 | `59/roles` | [查询企业组织的角色和各自权限](../../tests/goals-org.test.mjs#L283) | — | — | 待测 |
| 270 | M59 企业组织 | `59/list` | [列出我所属的企业组织和收到的组织邀请](../../tests/goals-org.test.mjs#L286)<br>[查看当前账号的企业组织和权限](../../tests/goals-org.test.mjs#L339) | — | — | 待测 |
| 271 | M59 企业组织 | `59/inspect` | [查青田组织的部门、成员和未处理邀请](../../tests/goals-org.test.mjs#L290) | — | — | 待测 |
| 272 | M59 企业组织 | `59/select` | [把当前企业组织切换到青田](../../tests/goals-org.test.mjs#L288) | — | — | 待测 |
| 273 | M59 企业组织 | `59/create` | [在企业账号下创建青田组织](../../tests/goals-org.test.mjs#L285)<br>[给企业账号创建云帆组织](../../tests/goals-org.test.mjs#L338) | — | — | 待测 |
| 274 | M59 企业组织 | `59/department` | [在青田企业组织下增设值班部](../../tests/goals-org.test.mjs#L292) | — | — | 待测 |
| 275 | M59 企业组织 | `59/editDepartment` | [把青田组织的值班部改名为运营部](../../tests/goals-org.test.mjs#L294) | — | — | 待测 |
| 276 | M59 企业组织 | `59/removeDepartment` | [删除青田组织已经空出的运营部](../../tests/goals-org.test.mjs#L326) | — | — | 待测 |
| 277 | M59 企业组织 | `59/invite` | [邀请沙盒乙作为只读成员加入青田企业的运营部](../../tests/goals-org.test.mjs#L297) | — | — | 待测 |
| 278 | M59 企业组织 | `59/update` | [将青田组织的沙盒乙调到根级，改任调度员](../../tests/goals-org.test.mjs#L321) | — | — | 待测 |
| 279 | M59 企业组织 | `59/revoke` | [把成员沙盒乙移出青田企业组织](../../tests/goals-org.test.mjs#L324) | — | — | 待测 |
| 280 | M59 企业组织 | `59/cancel` | [撤销青田企业组织发给沙盒乙的加入邀请](../../tests/goals-org.test.mjs#L302) | — | — | 待测 |
| 281 | M59 企业组织 | `59/leave` | [从我加入的青田企业组织退出](../../tests/goals-org.test.mjs#L314) | — | — | 待测 |
| 282 | M59 企业组织 | `59/join` | [接受青田企业组织发来的新邀请并加入](../../tests/goals-org.test.mjs#L312)<br>[再次加入邀请我的青田企业组织](../../tests/goals-org.test.mjs#L319) | — | — | 待测 |
| 283 | M59 企业组织 | `59/decline` | [拒绝青田企业组织发来的只读成员邀请](../../tests/goals-org.test.mjs#L307) | — | — | 待测 |
| 284 | M59 企业组织 | `59/audit` | [把青田企业组织的操作审计记录匿名导出](../../tests/goals-org.test.mjs#L328) | — | — | 待测 |
| 285 | M60 分布式调度 | `60/list` | [查云帆分布式调度的执行节点和待派队列](../../tests/goals-org.test.mjs#L340) | — | — | 待测 |
| 286 | M60 分布式调度 | `60/register` | [给云帆的分布式调度注册执行节点东站并下载一次性密钥](../../tests/goals-org.test.mjs#L348) | — | — | 待测 |
| 287 | M60 分布式调度 | `60/revoke` | [撤销云帆的东站执行节点](../../tests/goals-org.test.mjs#L354) | — | — | 待测 |
| 288 | M60 分布式调度 | `60/submit` | [把开放日资料提交到云帆组织的节点队列做原文摘录](../../tests/goals-org.test.mjs#L357)<br>[给组织的分布式调度队列再派一份开放日原句摘录任务](../../tests/goals-org.test.mjs#L360) | — | — | 待测 |
| 289 | M60 分布式调度 | `60/cancel` | [取消分布式队列里还没执行的开放日任务](../../tests/goals-org.test.mjs#L358) | — | — | 待测 |
| 290 | M60 分布式调度 | `60/local` | [让本站完成执行节点队列最前面的摘录任务](../../tests/goals-org.test.mjs#L362) | — | — | 待测 |
| 291 | M60 分布式调度 | `60/download` | [下载执行节点已交付的开放日摘录稿](../../tests/goals-org.test.mjs#L364) | — | — | 待测 |
| 292 | M61 订阅与计费 | `61/estimate` | [按示例套餐试算一百零一个单位的订阅费用](../../tests/goals-org.test.mjs#L342) | — | — | 待测 |
| 293 | M61 订阅与计费 | `61/summary` | [核对云帆组织当月的订阅状态和用量账单](../../tests/goals-org.test.mjs#L341) | — | — | 待测 |
| 294 | M61 订阅与计费 | `61/export` | [下载云帆企业订阅的匿名月用量账单表格](../../tests/goals-org.test.mjs#L370) | — | — | 待测 |
| 295 | M61 订阅与计费 | `61/checkout` | [给云帆组织的订阅创建结账链接并打开支付页](../../tests/goals-org.test.mjs#L343) | — | — | 待测 |
| 296 | M61 订阅与计费 | `61/sync` | [把云帆订阅本月已确认的超额用量上报给计费平台](../../tests/goals-org.test.mjs#L367) | — | — | 待测 |
| 297 | M61 订阅与计费 | `61/cancel` | [把云帆订阅改为到期取消续订](../../tests/goals-org.test.mjs#L372) | — | — | 待测 |
| 298 | M62 Mac 客户端 | `62/status` | [检查苹果电脑客户端能否逐次核准原生请求](../../tests/goals-org.test.mjs#L128) | — | — | 待测 |
| 299 | M62 Mac 客户端 | `62/notifications` | [开启苹果电脑离线工作台的原生未读提醒](../../tests/goals-org.test.mjs#L130) | — | — | 待测 |
| 300 | M62 Mac 客户端 | `62/test` | [请苹果电脑客户端发送一条系统提醒测试](../../tests/goals-org.test.mjs#L131) | — | — | 待测 |
| 301 | M62 Mac 客户端 | `62/service` | [连接苹果电脑客户端的本机服务窗口](../../tests/goals-org.test.mjs#L129) | — | — | 待测 |
| 302 | M62 Mac 客户端 | `62/update` | [请苹果电脑客户端检查有没有签名更新](../../tests/goals-org.test.mjs#L132) | — | — | 待测 |
| 303 | M62 Mac 客户端 | `62/hide` | [将苹果电脑的服务窗口收起到菜单栏](../../tests/goals-org.test.mjs#L133) | — | — | 待测 |
| 304 | M63 项目排期 | `63/list` | [列出所有交付排期，告诉我当前选中的是哪个，员工负荷如何。](../../tests/goals-projects.test.mjs#L243) | — | — | 待测 |
| 305 | M63 项目排期 | `63/estimate` | [按最多三人并行试算读书会的四项排期任务总工期，先不要保存。](../../tests/goals-projects.test.mjs#L230) | — | — | 待测 |
| 306 | M63 项目排期 | `63/create` | [用这份材料和四项分工新建山野书店读书会交付排期，截止到 2032 年 2 月 3 日 13 点 15 分。](../../tests/goals-projects.test.mjs#L233) | — | — | 待测 |
| 307 | M63 项目排期 | `63/select` | [把当前交付排期切回原来的山野书店读书会。](../../tests/goals-projects.test.mjs#L247) | — | — | 待测 |
| 308 | M63 项目排期 | `63/update` | [把山野书店读书会的排期复制一份作为独立的备用排期。](../../tests/goals-projects.test.mjs#L239) | — | — | 待测 |
| 309 | M64 并行执行 | `64/inspect` | [查读书会当前并行执行批次还能跑哪些任务，本机摘录有没有限制。](../../tests/goals-projects.test.mjs#L250) | — | — | 待测 |
| 310 | M64 并行执行 | `64/run` | [用本机摘录并行执行读书会当前批次所有未完成任务。](../../tests/goals-projects.test.mjs#L252) | — | — | 待测 |
| 311 | M65 版本审批 | `65/inspect` | [核查读书会第一项任务第一稿的引用、版本差异和审批阻碍。](../../tests/goals-projects.test.mjs#L257) | — | — | 待测 |
| 312 | M65 版本审批 | `65/decide` | [批准读书会当前待审任务的第一稿，请按前置依赖顺序一稿一稿地核准。](../../tests/goals-projects.test.mjs#L262) | — | — | 待测 |
| 313 | M66 交付打包 | `66/verify` | [请核验刚上传的交付压缩包，对照读书会当前批准版本确认一致。](../../tests/goals-projects.test.mjs#L272) | — | — | 待测 |
| 314 | M66 交付打包 | `66/pack` | [把读书会已批准的四份稿件打成交付压缩包并下载，不附完整原文。](../../tests/goals-projects.test.mjs#L268) | — | — | 待测 |
| 315 | M67 项目回放 | `67/replay` | [按事件顺序回放读书会项目进展，告诉我最后发生了什么。](../../tests/goals-projects.test.mjs#L276) | — | — | 待测 |
| 316 | M67 项目回放 | `67/export` | [把读书会项目的脱敏回放统计下载给我。](../../tests/goals-projects.test.mjs#L278) | — | — | 待测 |
| 317 | M68 员工会话 | `68/summary` | [查看林夏个人会话的轮次和偏好设置状态。](../../tests/goals-workplace.test.mjs#L55) | — | — | 待测 |
| 318 | M68 员工会话 | `68/preference` | [把林夏的长期工作偏好改为先写结论。](../../tests/goals-workplace.test.mjs#L58) | — | — | 待测 |
| 319 | M68 员工会话 | `68/memory` | [给林夏的个人会话记忆里加一条交稿准则，日期一律写明年份。](../../tests/goals-workplace.test.mjs#L60) | — | — | 待测 |
| 320 | M68 员工会话 | `68/experience` | [把核对清单前要确认版本的做法，作为林夏从刚交付这单获得的个人经验保存。](../../tests/goals-workplace.test.mjs#L64) | — | — | 待测 |
| 321 | M69 工具授权 | `69/available` | [林夏这单可以单独选用哪些已授权的扩展工具？](../../tests/goals-workplace.test.mjs#L43) | — | — | 待测 |
| 322 | M69 工具授权 | `69/revoke` | [撤销本单核对技能的工具授权并停止原单。](../../tests/goals-workplace.test.mjs#L81) | — | — | 待测 |
| 323 | M70 同事协作 | `70/progress` | [看这单的同事协作消息类型和各分支进度。](../../tests/goals-workplace.test.mjs#L51) | — | — | 待测 |
| 324 | M71 自主派工 | `71/inspect` | [核对这张自主派工单的授权、消耗和交稿版本。](../../tests/goals-workplace.test.mjs#L49) | — | — | 待测 |
| 325 | M71 自主派工 | `71/export` | [下载这个自主工作单的待验收交稿。](../../tests/goals-workplace.test.mjs#L53) | — | — | 待测 |
| 326 | M72 员工后台 | `72/remove` | [在员工后台永久移除这份已结束且已核账的工作单及其分支。](../../tests/goals-workplace.test.mjs#L68) | — | — | 待测 |
| 327 | M72 员工后台 | `72/wake` | [把后台等待补料的这张工单设为静默等待。](../../tests/goals-workplace.test.mjs#L79) | — | — | 待测 |
| 328 | M72 员工后台 | `72/intervene` | [停止员工后台的另一张在途工作单。](../../tests/goals-workplace.test.mjs#L87) | — | — | 待测 |
| 329 | M76 工作状态 | `76/list` | [查看林夏的真实工作状态列表。](../../tests/goals-workplace.test.mjs#L47) | — | — | 待测 |
