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
