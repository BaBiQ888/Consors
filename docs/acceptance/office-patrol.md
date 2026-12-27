# 第一人称巡视、员工电脑与面对面交流

关联 A02、A22、A87、A101、A116。沿用俯视和工位数据，在三维空间中就近查看本人交稿。操作步骤见[办公室指南](../guides/office.md#走到员工身边看交稿)。

## 第一期本机验证范围

2026-12-27，macOS、Node.js 24.10.0。使用临时公司、本地演练单、隔离 SQLite 和合成文字。浏览器读本地构建的 `Consors.html`，网页断线与迟到响应由测试替身控制。未连接个人公司、真实模型或外部工作单。只跑下列受影响用例，未做全量回归。

从已安装依赖的检出执行 `npm run build`。下列命令分别运行，文件并发为 1，共 38 个用例通过。

```sh
npm run test:module -- tests/desk-screens.test.mjs
npm run test:module -- tests/runtime-gateway.test.mjs
npm run test:module -- tests/showroom.test.mjs '^M9 |^M10 (rotating|changing|a browser)'
npm run test:module -- tests/office-interaction.test.mjs '^办公室'
npm run test:module -- tests/office-patrol.test.mjs
npm run test:module -- tests/office-seats.test.mjs
npm run test:module -- tests/interface.test.mjs '^desk collision|^3D ray|^M6 switching light'
npm run test:module -- tests/head-actions.test.mjs '^键盘可打开|^总经理名牌|^总经理小窗|^员工小窗随人|^窄屏下切换'
npm run test:module -- tests/office-production.test.mjs
```

| 范围 | 通过 | 核对结果 |
| --- | ---: | --- |
| M76、M80 | 2 + 4 | 员工服务与 v1 网关返回相同节选，验收令版本变化。拒绝越界输入，区分客户端、公司与人员集合。分项和待核对回执不提供正文。未变化时跳过快照。 |
| M9、M10 及办公室手势 | 7 + 4 | 三维场景、旋转布局、无 WebGL 2 回退和办公室手势保持可用。 |
| M1、M9、M76 巡视和电脑 | 6 | 门洞与边界、长帧、旋转和扩建、姿态恢复、最新版本与封面、换人换稿、纹理回收、只读打开来源、后台失败清空及关闭取消。 |
| M1、M21 座位与界面 | 5 + 3 | 楼上换座、点选、拖动、布置、光照。旧版也能复现俯视射线用例偏移，已按相邻楼层预览的 0.77 倍和布置的原倍率分别换算，保留原有断言。 |
| M1 小窗和正式页面 | 5 + 2 | 键盘操作、焦点恢复、员工及总经理草稿、窄屏小窗、构建内容。 |

## 浏览器复验

在隔离的无头 Chrome 中使用 WebGL 2 和 SwiftShader，未覆盖硬件显卡、实体手机或长时间负载。可在临时公司创建一份含特定数字的本地待验收任务，另一位员工保持无交稿，按下列步骤核对。

1. 在 1240 × 760 视口从俯视点「巡视」，看到员工姓名与工位屏幕上的测试数字。点屏幕和按 E 分别打开同一份交稿。按右键换人，上一位的正文消失。Esc 先关闭电脑。
2. 按 W 前进、拖动转向，按 V 恢复俯视。切至 390 × 844 视口再进入，按 0 回到起点，移动按钮与查看按钮分开显示，Esc 返回俯视。
3. 在四人公司将第二、第四位员工设为二层常驻，让第二位持有测试交稿。进入二层后按 V、E，名单为两人。右键连续切换两次回到持有交稿的员工。点「返回俯视」，从电脑图标仍能看到二层两人并打开交付文件。

## 兼容与回退

仅扩展只读命令，存档、数据库和部署参数不变。离线时保留本地交稿，旧服务不支持查询或请求失败时显示提示并允许重试。`npm run build` 和 `npm run check` 通过，包括前后端类型、依赖方向、设计和模块索引。需要撤销时整体还原本次提交，重新构建并重启对应服务，刷新页面即可，无需回滚公司数据。

## 第二期验证

2026-12-27，在 macOS、Node.js 24.10.0 上重新构建页面和本机服务。使用临时公司、内存数据库、合成交稿和受控模型响应。按变动范围选择工位查询、场景、员工单聊以及俯视下原有交互。文件并发为 1，以下命令逐条运行，55 个用例通过。没有运行全量回归。`npm run specs:sync` 与 `npm run architecture` 同步索引后，`npm run check` 的前后端类型、依赖方向、模块设计及索引检查通过。

```sh
npm run build
npm run test:module -- tests/desk-screens.test.mjs
npm run test:module -- tests/runtime-gateway.test.mjs
npm run test:module -- tests/office-patrol.test.mjs
npm run test:module -- tests/office-chat.test.mjs '^员工聊天 · (零额度|未连接|复用会议|本人近期|停止已发出)'
npm run test:module -- tests/office-intercom.test.mjs
npm run test:module -- tests/showroom.test.mjs '^M9 |^M10 (rotating|changing|a browser)'
npm run test:module -- tests/office-seats.test.mjs
npm run test:module -- tests/interface.test.mjs '^desk collision|^3D ray|^M6 switching light'
npm run test:module -- tests/head-actions.test.mjs '^键盘可打开|^总经理名牌|^总经理小窗|^员工小窗随人|^窄屏下切换'
npm run test:module -- tests/office-interaction.test.mjs '^办公室'
npm run test:module -- tests/office-production.test.mjs
```

| 范围 | 通过 | 观察结果 |
| --- | ---: | --- |
| A101、A116 后台和网关 | 3 + 4 | 选中的一人最多 12 份，其他人各一份。超出范围、重复或超长内容被拒绝。切换查询范围时重新计算修订值。 |
| A02、A22 巡视与电脑 | 10 | 快走、碰撞、遮挡、转身、恢复取景、分层、交稿识别、换稿、对比、原文与来源。验证多行代码和围栏中的 CSV，外链和 SVG 保持文字。输入法组字期间不响应翻页快捷键。 |
| A87 单聊与语音 | 5 + 7 | 复用既有会话，原有额度、离线草稿、停止请求、确认引用与语音打断规则有效。 |
| 场景与楼上落座 | 7 + 5 | 旋转与旧布局、降级显示、访问与换座正常。楼上用例发现附加旋转改变原始朝向的零值符号。保留原始朝向后通过单项复测，补验交流时位置不变、结束后朝向精确恢复。 |
| 原有俯视与正式构建 | 3 + 5 + 4 + 2 | 点选、光照、布局碰撞、面板草稿、键盘、拖放和正式页面文案通过。 |

### 浏览器复验步骤

1. 使用隔离的 Chrome、WebGL 2 和 SwiftShader。给默认第一位员工准备两份本地任务，一份已归档的文字稿，一份待验收的预约表。表格四行数字分别为 18、28、12 和 22。
2. 在 1240 × 760 视口进入巡视，工位名牌与显示器可见。按 F 可锁定鼠标，按 E 打开电脑并释放鼠标。图表和原表数值一致。按 D 可翻到文字稿。
3. 点本人进入面对面交流。离线起草后按 Esc、V 返回俯视，再次进入仍保留草稿。在 390 × 844 视口员工面部位于对话框上方，关闭后移动与查看按钮分开。
4. 另用[员工聊天测试](../../tests/office-chat.test.mjs)中的内存员工仓库、值班账本、网关与受控供应商为浏览器提供响应。在文字稿点「当面聊这份」。起草进度和修改建议均带上该稿标题，未产生模型请求。手动发送一条合成消息并收到受控回复。点右上角电脑回到同一稿件。回到俯视点同一员工仍能读到回复，受控供应商总共收到一次请求。
5. 未连接真实模型、麦克风或个人公司，未验证实体触屏、硬件显卡与长时间巡视。没有数据库、存档、依赖或配置迁移。旧服务配新页面时展开历史可能失败，保留本地记录。同步更新页面与服务并刷新。回退时还原本次提交，重新构建、重启对应服务并刷新网页。

## 巡视角色与视角切换

2026-12-27，macOS、Node.js 24.10.0。A22 增加可操控的巡视角色，复查 A02 工位交互、相机、楼层和降级行为。先运行 `npm run build:frontend`，只使用合成公司与隔离测试数据。按下列命令逐项运行，文件并发为 1，40 个用例通过。

```sh
npm run test:module -- tests/office-patrol.test.mjs
npm run test:module -- tests/showroom.test.mjs '^M9 |^M10 (rotating|changing|a browser)'
npm run test:module -- tests/office-seats.test.mjs
npm run test:module -- tests/interface.test.mjs '^desk collision|^3D ray|^M6 switching light'
npm run test:module -- tests/office-interaction.test.mjs '^办公室'
npm run test:module -- tests/office-production.test.mjs
npm run test:module -- tests/head-actions.test.mjs '^键盘可打开|^总经理名牌|^总经理小窗|^员工小窗随人|^窄屏下切换'
```

| 范围 | 通过 | 观察结果 |
| --- | ---: | --- |
| 人物、镜头和工位 | 14 | 双手与全身互斥，前景保留颜色、清深度并恢复自动清屏。切换不移动人物，按实际位移迈步，近墙收回镜头，遮挡和交互距离以本人为准。离开后回收前景与角色，存档未变。 |
| 三维和楼层 | 7 + 5 | 原有模型加载、动作、旋转布局、无 WebGL 2 降级、楼上落座、换座与取消仍正常。 |
| 俯视与界面 | 3 + 4 + 2 + 5 | 家具碰撞、灯光、射线、拖放、员工小窗、草稿、键盘操作与正式文案通过。 |

### 浏览器复验

在隔离的 Chrome 中用 WebGL 2 和 SwiftShader 加载构建页面，沿用第二期的临时预约表。初次验证发现旧起点背后的窗框和书架会挡住人物，调整了过道起点、显示器朝向和镜头遮挡检查。以下为调整后的结果。

1. 1240 × 760 视口从俯视进入。能看到手指、左腕表与袖口。按 E 打开员工电脑，核对交稿标题，按 Esc 关闭。
2. 按 C 切到身后，头、脚、背包和工位均可见。对准员工按 E 进入对话。输入框按 C 只输入文字，Esc 后回到第三人称。
3. 按 V 返回俯视，再按 V 继续第三人称。按住 Shift 和 W 在工位之间移动，松开后按 0 回到起点。
4. 调整为 390 × 844 视口，点击人称按钮切回双手视角。按 V 退出，页面无脚本错误。

运行 `npm run specs:sync`、`npm run architecture`、`npm run check` 和 `npm run build` 核对索引、前后端类型和构建。未做全量回归、硬件显卡性能、实体手机或长时间运行测试。仅涉及本地渲染和交互，没有新增依赖、模型调用、服务端或存档变更。回退时还原本提交、重新构建网页并刷新。
