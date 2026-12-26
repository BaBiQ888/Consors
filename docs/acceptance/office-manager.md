# 总经理工位与指定派工

涉及 M1 A01、A02，M9 A22，M101 A177、A178，M107 A189 和 M110 A195、A196 的相关场景。使用临时工作副本、合成公司、内存数据库与受控模型。运行 Node.js 23.8.0，先执行 `npm run build`，调整界面后执行 `npm run build:frontend`。执行 `npm run specs:sync`、`npm run architecture` 后，`npm run check` 通过。各文件通过 `npm run test:module` 单独执行，文件并发为 1。

| 复验命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/interface.test.mjs '^create a blank company\|^3D ray\|^M9 (floor guide\|company switching)'` | 4 项通过。空白公司、模板与切换，隐藏标签后点人物及桌面，布置与视角复位 |
| `npm run test:module -- tests/office-interior.test.mjs '总经理'` | 1 项通过。东扩和四个朝向，选择近椅，移除转椅后避让家具与汇报点 |
| `npm run test:module -- tests/company-assistant.test.mjs` | 6 项通过。指定负责人后，受控模型首次误派，收到失败观察后更正。确认前无单，确认后仅一张原团队工单。拒绝跨公司编号、错误主管调用、空单与过期授权 |
| `npm run test:module -- tests/company-surface.test.mjs` | 4 项通过。手动交付可完成本地摘录，保留员工旧草稿。公司切换后原负责人、草稿和材料不带入 |
| `npm run test:module -- tests/company-operations.test.mjs '授权主管\|等待原单'` | 2 项通过。未指定人选时保留主管组队、项目派工与原单补证 |
| `npm run test:module -- tests/daily-surface.test.mjs '默认让出办公室\|助手示例'` | 2 项通过。日常界面名单、员工聊天及助手示例 |

首轮新增的改派用例漏传主管组队所需的轮次上限，工具参数检查先行拒绝。补齐测试输入后单独执行 `npm run test:module -- tests/company-assistant.test.mjs '拦截改派'`，再复验该文件，均通过。

Chrome 使用隔离配置打开本地构建的 [Consors.html](../../Consors.html)，检查 WebGL 2 全层、CEO 办公室近景和派工窗口。1440 × 830 下点击人物后焦点进入需求框，Esc 退出后聚焦名牌按 Enter 可再次打开。390 × 844 下核对全层和手动交付入口。未验证外部模型的实际选人、真实计费、手机触屏和桌面安装包。未运行全量回归。

旧存档直接使用，员工名册、工位和授权记录不变。回退本次提交并重建即可恢复原界面。已经接单的工作仍应按原编号处理，不能因回退再次派发。

## 总经理办公室常驻 · M9 A22

在隔离的 Chrome 配置中用示例工作室打开本地构建。旧版从「楼层导览」进入「主办公区」后，东翼和总经理都消失了。[场景测试](../../tests/office-floor.test.mjs)首次执行时也在东翼可见性断言失败。修复后，东翼地板、总经理办公室和卫生间一起保留。其他房间的近景仍可将总经理移出画面。

使用 Node.js 23.8.0，先运行 `npm run build`，修改场景后运行 `npm run build:frontend`。逐文件运行以下复验。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/office-floor.test.mjs '总经理办公室'` | 复现后单独复测通过 |
| `npm run test:module -- tests/office-floor.test.mjs '^M9 \|^M10 (each side\|all eleven\|software layout)'` | 6 项通过。核对扩建、搬迁、旋转、房间投影、活动与软件渲染布置 |
| `npm run test:module -- tests/interface.test.mjs '^3D ray\|^M9 (floor guide\|company switching)'` | 3 项通过。核对场景点选、导览、布置复位和公司切换 |

Chrome 使用 WebGL 2 软件渲染。1440 × 830 下从会议室切回主办公区，点击总经理名牌后焦点进入需求框。390 × 844 与 1680 × 860 下核对名牌和工位入镜。未测试真机触屏、独立显卡性能或全量回归。回退本次常驻修复并重建前端即可恢复旧取景，存档无需迁移。

## 总经理悬停与直接聊天

M1、M9、M68、M88、M101 和 M110 的相关场景。总经理名牌曾经只响应点击，人物命中也被员工名册过滤。旧版运行 `npm run test:module -- tests/head-actions.test.mjs '总经理'`，名牌和隐藏标签后的人物都没有弹出菜单。两项单独复测通过。点桌面中心的投影测试还发现射线会穿过桌面选中腿部。修正遮挡判断后，先用 `npm run test:module -- tests/interface.test.mjs '^3D ray'` 复测通过，再检查公司切换。

Node.js 23.8.0，使用合成公司与内存数据库。执行 `npm run build`，前端调整后运行 `npm run build:frontend`。逐文件复验，文件并发为 1。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/head-actions.test.mjs` | 8 项通过。名牌和人物、收起与焦点、触摸事件和原有员工操作 |
| `npm run test:module -- tests/office-chat.test.mjs '总经理\|复用会议会话\|未连接服务\|停止已发出的请求\|零额度'` | 5 项通过。受控模型连续两次回复，使用同一个总经理会话，账本累计两次。无管理工具、员工草稿或个人偏好，无工单 |
| `npm run test:module -- tests/interface.test.mjs '^3D ray\|^M9 company switching'` | 2 项通过。人物聊天、桌面派工、切换到空白公司 |
| `npm run test:module -- tests/company-assistant.test.mjs '总经理\|同一目标\|空公司.*\|已有公司.*'` | 4 项通过。原管理工具、指定负责人、确认前后接单与撤权 |
| `npm run test:module -- tests/company-surface.test.mjs '总经理\|空公司'` | 2 项通过。聊天转手动交付和空公司 |
| `npm run test:module -- tests/office-interaction.test.mjs '^办公室'` | 4 项通过。员工、文件与便签拖放和取消 |

Chrome 使用隔离配置与 WebGL 2 软件渲染，1366 × 810 下从名牌移入菜单，点击聊天后焦点进入消息框，点「交代工作」切到需求框。人物本体可悬停或点击直接聊天。390 × 844 下核对聊天对话框。未连外部模型，未验证真实费用、真机触屏、语音通话或全量回归。

聊天使用已有仅聊天标记，服务端与前端需要一起更新并重新启动本机服务。旧服务会拒绝总经理聊天，页面保留输入，不自动重发。回退本次提交并重新构建前后端即可恢复原入口，无需迁移存档。已开启的浏览器聊天保留设置可在回退前从聊天设置中清空。

## 总经理头顶小窗

原先聊天和派工共用全局弹窗层，打开后无法操作办公室。M1、M9 和 M88 改为在画布上方定位非模态小窗。M68 的聊天身份、M101 和 M107 的管理与接单路径保持不变。M110 和 M117 复验入口与信息精简。

使用 Node.js 23.8.0、合成公司、受控模型和内存数据库。运行 `npm run build`，调整界面后执行 `npm run build:frontend`。逐文件运行，文件并发为 1。最初测试假设所有视口都能在头顶放下整张卡片，按小视口的剩余高度改为检查向下定位。从布置返回的用例改用精简视图的「对话」按钮，重新读取恢复显示的名牌。单独复测通过后复验整个头顶菜单文件。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/head-actions.test.mjs` | 9 项通过。鼠标、键盘、触摸事件、隐藏名牌、缩放、从布置进入、切换页签与收起恢复草稿 |
| `npm run test:module -- tests/interface.test.mjs '^3D ray\|^M9 company switching'` | 2 项通过。三维人物与桌面分别命中聊天和派工，切换公司重置 |
| `npm run test:module -- tests/office-chat.test.mjs '总经理直接聊天'` | 1 项通过。连续回复使用同一身份，不调用管理工具 |
| `npm run test:module -- tests/company-surface.test.mjs '总经理\|空公司'` | 2 项通过。离线手动交付和空公司，换公司清空人选和文字 |
| `npm run test:module -- tests/company-assistant.test.mjs '总经理\|空公司.*'` | 3 项通过。核对分工时查看员工进度、切换聊天和收起小窗，确认前无工单，确认后仅一单。覆盖过期授权和空公司组建 |
| `npm run test:module -- tests/daily-surface.test.mjs '空成果\|默认让出办公室'` | 2 项通过。无示例或顶层弹窗，附件直接添加，授权默认折叠 |
| `npm run test:module -- tests/company-operations.test.mjs '授权主管\|等待原单'` | 2 项通过。项目接单、复验和原单补证仍受原确认约束 |

Chrome 使用临时配置和 WebGL 2 软件渲染。1366 × 810 下悬停总经理选择交代工作，输入目标后从同事名牌点工作进度。使用合成工作状态响应，侧栏显示执行中工单，小窗宽 338 像素，随场景让出侧栏，收起再展开保留目标。390 × 844 下核对聊天和派工的边界与输入焦点。未验证真实模型费用、独立桌面程序、真机触屏或全量回归。

回退本次提交并重新构建前端可恢复原对话框，无存档迁移。已接单工作仍按原单号核对。

## 员工头顶小窗

M1、M9、M88、M110 和 M117 将员工互动从侧栏移到本人头顶，延续总经理小窗的派工与进度并排查看方式。M68 聊天和 M76 工作状态沿用原会话与工作单。姓名牌、人物、工位、团队名单和工作台共用员工选择。本次先验证聊天、派工与进度，档案和历史的后续改动见[下节](#员工档案和历史记录)。

Node.js 23.8.0，使用合成公司、受控模型、临时页面和内存数据库。运行 `npm run build`，界面调整后执行 `npm run build:frontend`。测试按文件串行运行，文件并发为 1。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/head-actions.test.mjs` | 12 项通过。三种常用操作无侧栏，焦点、切人、收起、缩放、隐藏标签后的走动与窄屏切换均保留正确对象 |
| `npm run test:module -- tests/office-interaction.test.mjs` | 6 项通过。便签、邀请协作、文件拖放与取消、离线交付、工位与工作台入口 |
| `npm run test:module -- tests/interface.test.mjs '^historical tasks\|^3D ray\|^idle behaviour\|^M9 '` | 6 项通过。人物拾取、历史只读、派工中断活动、导览和换公司 |
| `npm run test:module -- tests/office-chat.test.mjs '复用会议会话\|未连接服务\|停止已发出的请求\|本人近期交稿\|总经理直接聊天'` | 5 项通过。聊天隔离、未连接草稿、取消与迟到回复、按次引用 |
| `npm run test:module -- tests/entry-private.test.mjs '员工小窗\|交稿同步'` | 2 项通过。确认前无模型请求，按本人原单查看、验收和另存。换人不泄露之前的求助 |
| `npm run test:module -- tests/company-assistant.test.mjs '总经理按指定负责人'` | 1 项通过。核对分工期间查看同事进度，确认后仅接一单 |
| `npm run test:module -- tests/daily-surface.test.mjs '默认让出办公室\|空成果'` | 2 项通过。名单进入聊天、草稿起草任务、档案入口与助手入口 |

Chrome 在临时用户目录中使用 WebGL 2 软件渲染和合成的账本、工作状态响应。初测中，窄屏收起按钮挡住了另一人的输入框，后排小窗遮住前排同事。调整上下位置与紧凑模式后，1366 × 810 下总经理派工与林夏的进度、任务输入同屏可见，无侧栏。390 × 844 下切到阿禾的进度，收起总经理的按钮位于人物下方。自动化输入和视口模拟未涵盖真机键盘、桌面安装程序、真实模型费用或全量回归。

回退本次提交并重建前端即可恢复员工侧栏。存档、账本和工作单无需迁移，已经接单的任务按原编号查看。

## 员工档案和历史记录

M1、M88、M117。姓名牌菜单和员工页签统一进入本人头顶小窗。档案可在原处编辑、取消和保存。查看本人参与的项目、任务和成长依据时保留小窗，返回列表恢复展开数量和滚动位置。独立项目页、形象编辑器、模型设置、专业工作单与工位布置保留原入口。未保存的档案编辑随切换员工或页签丢弃，收起再展开可继续编辑。

复现时，旧页面点击「档案」出现一个侧栏。首次失败输出完整 DOM 耗尽测试进程堆空间，改为断言侧栏元素数量后单独复现。首次测试返回列表时，合成 Esc 事件未设置可取消，场景也收到了退出操作。按浏览器键盘事件设置后复测，检查恢复位置与焦点。未调整任务状态、预算或执行授权。旧版任务仍只读。

Node.js 23.8.0，使用临时公司、合成任务、受控接口与本地存储。执行 `npm run build`、`npm run build:frontend`、`npm run specs:sync`、`npm run architecture` 与 `npm run check`。按下列文件单独执行，文件并发为 1。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/head-actions.test.mjs` | 12 项通过。名牌与人物交互、编辑重名报错、焦点、总经理小窗同屏及窄屏切换 |
| `npm run test:module -- tests/interface.test.mjs '^员工历史\|^create a blank\|^historical tasks\|^M8 profile permissions\|^M7 automatic plan'` | 5 项通过。翻页、项目与任务详情、收起与返回、切人、档案编辑、权限与工作记忆 |
| `npm run test:module -- tests/office-appearance.test.mjs '^M1 '` | 3 项通过。旧存档、协作锁定、招聘和档案内自定义形象 |
| `npm run test:module -- tests/office-face.test.mjs '^M1 recruiting'` | 1 项通过。形象修改、撤销和刷新 |
| `npm run test:module -- tests/session-ui.test.mjs '离线员工详情\|服务版展开才'` | 2 项通过。会话偏好和换人时取消旧请求 |
| `npm run test:module -- tests/daily-surface.test.mjs '默认让出办公室\|空成果'` | 2 项通过。聊天、草稿、档案与历史切换无侧栏，不派工 |
| `npm run test:module -- tests/shell-layers.test.mjs '表单\|界面提交'` | 4 项通过。失败不提交、身份与工位校验、历史记录不变 |
| `npm run test:module -- tests/entry-private.test.mjs '员工小窗\|交稿同步'` | 2 项通过。交付来源、原单进度与授权边界 |

临时 Chrome 用户目录使用 WebGL 2 软件渲染。在 1366 × 840 查看阿禾档案、编辑表单、七条任务的历史列表和旧任务详情，在 390 × 844 查看林夏的历史，在 320 × 660 查看档案并进入编辑。小窗均无横向溢出，侧栏元素数为零。未覆盖真机软键盘、桌面安装程序、真实模型费用或全量回归。

回退本次提交并重建前端即可恢复原来的档案弹窗和侧栏入口。无需迁移公司存档、会话或工作单。

## 员工菜单遮挡小窗

2026-12-26，M1、M88、M117。点击员工打开聊天，移开鼠标，再移回同一人的姓名牌。修复前，悬停菜单盖住聊天输入框。修复后，本人小窗展开时无重复菜单，输入框仍持有焦点。收起小窗后，悬停又能打开菜单。

Node.js 24.10.0，使用合成公司和临时存储。执行 `npm run build` 和 `npm run check`，按文件串行验证，文件并发为 1。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/head-actions.test.mjs` | 15 项通过。覆盖姓名牌、隐藏姓名牌后的人物命中、收起与展开、切人、邻座菜单翻转和总经理小窗 |
| `npm run test:module -- tests/office-interaction.test.mjs '办公室 ·'` | 4 项通过。复核同一人物入口的便签、文件和协作拖放 |
| `npm run test:module -- tests/office-chat.test.mjs '未连接服务时\|零额度时\|总经理直接聊天'` | 3 项通过。离线与零额度时保留输入，总经理聊天不派工 |

Chrome 使用临时配置加载离线构建，关闭 WebGL。1366 × 840 和 390 × 844 下核对鼠标悬停、键盘打开与 Esc 退出、模拟轻触和收起再展开。主动打开本人菜单时小窗暂时隐藏，关闭后草稿仍在。邻座避让使用模拟矩形验证，上下空间都不足时仍可能遮住其他人的小窗。未覆盖真机触屏、真实模型或全量回归。

回退本次提交并重新构建前端即可恢复原来的菜单行为，无需迁移存档、会话或任务。
