# 办公室交付与员工协作复验

2026-12-20 · [原始问题与复现步骤](office-usability.md) · [员工聊天](../guides/personal.md) · [项目与会议](../guides/projects.md)

## 修复范围

- **交付和消息**　模型回执计入用量。服务端按工作单产生待办，员工进度、工作概览和消息中心共用待办语义。点击通知直达原单。验收或退回刷新其他视图，另存文件仍由用户决定。
- **会话**　同一员工继续使用原会话。只在当前标签页恢复最近的普通消息，页面最多保留十二组，发送最多六组。在本人聊天中查看、下载或明确引用一份近期私聊交稿，发送和下载前复核工作单与权限。引用不进入持久聊天记录。该入口不自动读取会议或其他项目的材料。
- **工具与结果**　会议行动清单、文档脱敏、表格排版加入可授权目录。员工须同时具备岗位权限、市场授权和本单授权。网页正文仍限手动运行。新来源工单区分普通稿件、依赖工具的交付、受阻。工具类结果校验本单实际调用证据，缺失或失效时转求助。是否依赖某项指定工具由模型依据目标判断，平台不会通过匹配用户文本决定工作流。
- **项目与入口**　支持自主执行的服务默认按目标立项，独立选择文章模板。群聊可直接留言，参与项目讨论不再自动阻止受邀参会。头像操作区分交代工作、协作和交资料。工作台支持搜索聊天、文件、预算和任务。文件名可修改，单模型不再展示与自身的比价。

## 真实模型复验

用独立临时目录、新版应用服务、SQLite、打包页面与 JSDOM 模拟事件完成。页面请求通过应用 HTTP 处理器发送，模型网络请求使用本机已保存连接。没有把日常公司存档、凭据或真实材料作为测试输入。共使用 10 次模型额度，结束时预留为零。首次问候仍在等待时重载，未重发，后续用独立问候检查普通消息恢复。

| 场景 | 观察结果 |
| --- | --- |
| 交代写读书会邀请函 | 生成符合时间、地点要求的稿件。工作概览、消息待处理和员工后台各显示同一项。消息直达原单 |
| 回到聊天，先下载再引用交稿询问时间地点 | 生成 Markdown 下载请求。员工答对时间地点。重载后保留已完成的普通问候，引用对话未恢复 |
| 员工进度确认验收 | 当前工作和下方状态同时变为已验收，未读归零，无需点击第二个刷新按钮 |
| 安装会议行动清单，授权员工并在本单勾选 | 观察到实际工具调用和两条明确到人、日期的清单，产生一份待验收工作 |
| 另派未获授权的文档脱敏任务 | 员工发起求助，未生成待验收稿。工作概览和消息中心均显示一项待验收、一项求助 |

实测发现一次工具交稿包含内部函数名。后续已调整员工指令，要求默认省略执行细节。未据此承诺模型每次都使用相同措辞。验证期间，原常驻 API 未能重新加载。此处只记录独立新版服务上的结果。未验证 Chrome 真机视觉效果、系统文件落盘、真实跨设备同步及 PostgreSQL 实例。

## 分模块回归

Node.js 24.10.0。构建用 `make build`，同步索引后用 `npm run check` 检查类型、依赖、设计和模块图。按聊天、工具、交付、项目及其直接依赖拆分，以下每条命令独立执行，文件并发 1，共 66 个不同用例通过。没有全量回归。

| 通过 | 单次验证命令 |
| ---: | --- |
| 3 | `make test FILE=tests/work-status-harness.test.mjs PATTERN='退回与验收\|根单结束后\|自主单按实际'` |
| 4 | `make test FILE=tests/entry-private.test.mjs PATTERN='私聊原地派工\|员工侧栏\|单模型仅展示\|交稿同步待办'` |
| 4 | `make test FILE=tests/m42.test.mjs PATTERN='问候和单步\|真实交付、项目审阅\|离线双入口同步\|发行页从铃铛'` |
| 10 | `make test FILE=tests/office-chat.test.mjs` |
| 4 | `make test FILE=tests/delivery-outcome.test.mjs` |
| 3 | `make test FILE=tests/m69.test.mjs PATTERN='内置文字技能\|运行时新增\|拒绝冒充'` |
| 2 | `make test FILE=tests/entry-consent.test.mjs PATTERN='内置文字工具\|明确选择参与人'` |
| 1 | `make test FILE=tests/tool-runtime.test.mjs PATTERN='会议行动清单通过'` |
| 3 | `make test FILE=tests/project.test.mjs PATTERN='目标项目\|项目讨论成员\|new rooms'` |
| 6 | `make test FILE=tests/entry-chat.test.mjs` |
| 6 | `make test FILE=tests/head-actions.test.mjs` |
| 6 | `make test FILE=tests/office-interaction.test.mjs` |
| 1 | `make test FILE=tests/m33.test.mjs PATTERN='UI explains'` |
| 4 | `make test FILE=tests/m71.test.mjs PATTERN='本机兼容服务\|拒绝未授权\|正常文本结束\|工作单依次加载'` |
| 1 | `make test FILE=tests/entry-team.test.mjs PATTERN='团队原入口按人选用插件'` |
| 1 | `make test FILE=tests/m14.test.mjs PATTERN='会议清单、权限继承'` |
| 4 | `make test FILE=tests/work-status-desk.test.mjs PATTERN='工作状态只展示\|工作状态同号\|只在首屏串行\|工作状态拒绝'` |
| 2 | `make test FILE=tests/entry-mode.test.mjs PATTERN='私聊先选\|会议在首轮'` |
| 1 | `make test FILE=tests/wake-desk.test.mjs PATTERN='等证据和静默'` |

首次技能检查遇到构建产物滞后，重新构建后通过。员工侧栏用例调整为允许只读的公司待办摘要，未打开进度时禁止全量状态读取。会议用例首轮进程退出，拆分逐项核对后单文件六项通过。

## 兼容和回退

既有模型工作单沿用原交付协议，旧项目保留文章制作和历史文件。新增目标项目字段随存档导出，未改数据库表。升级应同时更新前端构建和 API，重启后刷新页面。回退前保留当前存档与服务数据，先处理在途任务和待核费用，回滚相应提交并重新构建与重启。旧版不认识的新项目及授权请在新版中保留和导出，禁止以旧版覆盖唯一存档。

## 2026-12-20 展示与易读性补验

Node.js 23.8.0，使用临时浏览器上下文、合成数据和受控响应。先执行 `npm run build`。按姓名牌投影、目标项目、交付预览和待办读取选择以下用例。逐条运行，文件并发为 1，共 18 个不同用例通过。

| 范围 | 通过 | 复验命令 |
| --- | ---: | --- |
| M1、M88 姓名牌与操作 | 5 | `npm run test:module -- tests/head-actions.test.mjs '姓名牌\|三维人物'` |
| M9 镜头与茶歇 | 2 | `npm run test:module -- tests/interface.test.mjs 'M9 tea break\|M9 floor guide'` |
| M3 入座隐藏与离场 | 1 | `npm run test:module -- tests/interface.test.mjs 'M3 all four actors'` |
| M3 项目归档与读回 | 1 | `npm run test:module -- tests/entry-chat.test.mjs '默认目标项目'` |
| M2 编辑与下载字节 | 1 | `npm run test:module -- tests/interface.test.mjs 'Pi private task'` |
| M4 文件预览和批注 | 2 | `npm run test:module -- tests/interface.test.mjs 'M4 file center can search\|M4 comment directly'` |
| M76 同步、回执与超时 | 4 | `npm run test:module -- tests/work-status-desk.test.mjs '工作待办重新同步\|只在首屏串行\|工作状态拒绝\|工作状态同号'` |
| M81、M42 原入口与待办 | 2 | `npm run test:module -- tests/entry-private.test.mjs '私聊原地派工\|交稿同步待办'` |

- 无头 Chrome 打开本地构建，四名初始员工，全层缩小四次。820 和 390 像素宽时原先存在姓名牌相交，调整后在 1024、820、390 像素宽均无相交。另在 1024 × 740 发起两人茶歇后返回全层，直到两人显示「聊近况」，154 次动画采样中场内姓名牌未相交。未覆盖高密度满员、所有镜头和触屏实机。
- 从项目打开含长目标、四列 87 行表格的合成交稿。原先目标与结果各有纵向滚动，1360 像素宽时侧栏内容区宽约 365 像素。调整后约 596 像素，1360、1024、820、390 像素宽时均识别全部数据行，侧栏无横向溢出，内部无额外纵向滚动。模拟 DOM 核对转义竖线、HTML 纯文本、代码围栏和原文下载，未做完整 Markdown 语法或系统落盘验证。
- 受控服务拒绝待办筛选后延迟重试回执，修复前旧提示保留。修复后等待期间禁用重试，连续失败可辨认，返回有效空页后才提示成功和暂无待办。未重启或诊断常驻服务，未核对实际用量、复核次数或外部回执。

本次只调整前端展示。回退时恢复对应前端文件并重新构建，无存档迁移。

## 2026-12-26 合并后复验

Node.js 24.10.0，使用 JSDOM、合成公司、内存 SQLite 和受控响应。用 `npm run build` 构建。下表每行单独执行 `npm run test:module -- tests/<文件>.test.mjs`，有筛选时追加表中单引号内的参数。文件并发为 1，合计 46 个不同用例通过，重复复测不计入总数。

| 关注点 | 文件 | 筛选参数 | 通过 |
| --- | --- | --- | ---: |
| M1、M88 姓名牌定位、键盘与轻触 | head-actions | `'姓名牌\|三维人物\|键盘可打开\|员工走动\|窄屏下切换'` | 8 |
| M9 导览与茶歇中断 | interface | `'^M9 (floor guide\|tea break)'` | 2 |
| M3 入座与离场 | interface | `'^M3 all four actors'` | 1 |
| M3 项目验收、读回与交接 | entry-chat | `'^M3 '` | 2 |
| M2 原文编辑、下载与恢复 | interface | `'^Pi private task'` | 1 |
| M4 表格、围栏与批注 | interface | `'^M4 (file cent\|comment directly)'` | 3 |
| M4 文件版本 | file-versions | 全文件 | 2 |
| M81 私聊、待办与预算入口 | entry-private | `'私聊原地派工\|交稿同步待办\|单模型仅展示估价\|私聊原入口补齐资料'` | 4 |
| M81 团队归档 | entry-team | `'^M81 团队仅授权'` | 1 |
| M42 消息读取与定位 | m42 | `'离线双入口\|发行页从铃铛\|问候和单步调用\|拒绝通知'` | 4 |
| M42、M76 重试、过期状态、费用与分页 | work-status-desk | 全文件 | 10 |
| M76 执行人、游标和只读范围 | work-status-duty | `'^M76 (值班按当前执行人\|值班复合游标\|列表只读)'` | 3 |
| M5 简报、历史与费用标签 | ledger-history-ui | 全文件 | 4 |
| M5 核账与恢复 | interface | `'^M5 private model work waits'` | 1 |

- 先复现待办请求失败后消息中心仍显示「暂无消息」和零条未读，再核对当前公司与账号筛选、重试和恢复。预览测试先复现代码块提前结束后多显示一张表格，再验证结束标记、行内反引号、原文与保存结果。
- 预算测试对普通回执沿用共享状态文案，对已登记调用单独核对费用标签。茶歇测试在页面直连模型入口移除后，改用隔离的值班队列和模拟模型，核对授权前零调用、授权后一次调用和两人状态。
- 同步至 `d1226a7` 后重新构建并复测姓名牌、项目读回、文件预览、私聊待办、费用和消息重试等路径。本轮未使用真实模型、供应商账单、实机触屏或真实浏览器。回退时还原本次提交并重新构建，无需改动存档和数据库。
