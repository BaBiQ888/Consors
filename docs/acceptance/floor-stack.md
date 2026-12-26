# M21 A40 · 主场景多楼层

## 场景和边界

旧版可在扩张面板保存楼层，办公室只收到总层数。用三层合成公司在旧页面运行 `npm run test:module -- tests/floor-stack.test.mjs '主场景'`，预期三个楼号按钮，实际为零。修改后，从公司楼层数据生成当前三维场景与相邻楼层预览，楼上继承原员工编号。切层不写工作状态、不调用模型或生成任务。

检查 [M21 的数据和场景边界](../../specs/021-m21/plan.md)、M1 招聘与编辑、M9 镜头和员工动作、M10 布置、M17 离岗与 M88 头顶交互。常驻和来访可同时登记，来访优先。上层的桌椅按人数排布，不把临时坐标写回办公布局。布置、宠物、会议动作和总经理保留在一层。

## 复验

使用 Node.js 23.8.0、临时工作副本、合成公司与临时浏览器存储。执行 `npm run build`、`npm run build:frontend`、`npm run specs:sync`、`npm run architecture`、`npm run check`。逐个文件运行，文件并发为 1。

| 命令 | 结果 |
| --- | --- |
| `npm run test:module -- tests/floor-stack.test.mjs` | 5 项通过。选层、虚化邻层、员工头顶小窗、滚轮防连跳、触屏手势与取消、键盘边界、固定与恢复、常驻、来访及顶层关闭 |
| `npm run test:module -- tests/m21.test.mjs` | 8 项通过。装修与改建、一至八层边界、图书馆与机房权限、培训和存档校验 |
| `npm run test:module -- tests/interface.test.mjs '^create a blank\|^3D ray\|^M9 \|^desk collision'` | 6 项通过。建公司和招聘、人物与工位拾取、导览、布置和换公司 |
| `npm run test:module -- tests/m17.test.mjs '离岗\|复职'` | 4 项通过。离岗、复职及工具撤权 |
| `npm run test:module -- tests/showroom.test.mjs '^M9 the Blender\|^M10 a browser\|^M10 a restored'` | 3 项通过。模型释放、存档扩建和无 WebGL 路径 |
| `npm run test:module -- tests/head-actions.test.mjs '三维人物本体\|总经理小窗跟随镜头\|员工小窗随人定位\|员工走动'` | 4 项通过。人物交互、镜头跟随、聊天和派工草稿 |
| `npm run test:module -- tests/office-interaction.test.mjs '拖员工\|三维小人\|点头像回办公室'` | 3 项通过。拖放、取消和从工作台回到本人 |

Chrome 临时用户目录，WebGL 2 软件渲染。三层公司在 2F 有两名常驻员工与一名图书馆访客，3F 有一名员工。首轮发现窄屏的楼号横排遮住名牌，改用纵列并在竖屏靠下显示。1340 × 830 通过滚轮从 1F 切到 2F，查看两张相邻预览与三个员工名牌。点图钉刷新后仍为固定的 2F。390 × 844 查看竖排楼号，取消固定后点 3F 成功切换。未覆盖真机触控、所有显卡、满员八层性能、真实模型或全量回归。

## 兼容与回退

旧存档无需迁移，未分配员工默认常驻一层。当前层与固定状态按公司写入浏览器本地偏好，禁用本地存储时仅在本次打开期间生效。新版的常驻名单保存在公司楼层中，旧版严格校验无法读取新增字段。回退前先在新版备份，结束来访并把所有常驻员工调回一层，确认楼层没有 residents 字段后导出兼容副本。回退本次提交并重新构建前后端，使用兼容副本。原工位编号、任务和权限不变。
