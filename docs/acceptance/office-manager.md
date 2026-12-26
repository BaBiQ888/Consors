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
