# 角色外观与三维预览验收

对应 M1 的 A01、A02 和 M9 的 A22、A23。见[操作步骤](../guides/office.md#自定义员工形象)、[档案设计](../../specs/001-m01/plan.md)和[动作设计](../../specs/009-m09/plan.md)。

## 浏览器操作

在 macOS 的临时 Chrome 配置中使用构建后的 Consors.html、内置四人公司和虚构的新员工。桌面视口 1230 × 826，办公室全景 1512 × 970，窄屏视口 390 × 844。启用 WebGL 2。浏览器的窄屏检查不代表触屏真机结果。

1. 从团队成员进入档案。为第一位员工选择鹅蛋脸、长发、中分、圆框眼镜、耳机、卫衣与半裙。切换站立、走路、坐下、打字和开会，检查面部取景、拖动旋转、滚轮缩放、暂停、复位。保存后只该员工的形象改变。
2. 进入编辑档案，随机搭配、撤销、重做，按 Esc 退出内层弹窗。外层表单仍在，提交后刷新，第一次保存的形象保持不变。
3. 分别设置其余三位员工的肤色、发型、帽子、眼镜、耳饰与穿搭。在「…」→「员工」→「招聘员工」填写新员工的姓名和职位，应用波波头与针织衫，在窄屏确认入职。刷新后核对五名员工与保存前逐项一致，任务数仍为零，导出公司存档。
4. 在缺少 WebGL 2 的测试环境中验证头像回退、招聘表单草稿、重载和切回预设。模型只在本地组合，不请求外部图像或模型服务。

## 分模块复验

使用 Node.js 24.10.0、与锁文件匹配的本地依赖副本，先运行 `npm run build`。以下各行分别执行，文件并发为 1。

| 命令 | 通过 |
| --- | --- |
| `npm run test:module -- tests/office-appearance.test.mjs '^M1 '` | 3 项。旧档、畸形字段、员工身份与项目限制、表单和刷新 |
| `npm run test:module -- tests/office-appearance.test.mjs '^M9 '` | 2 项。全部选项的网格、资源释放、脚底与键盘坐标、走动中换装和会议返回 |
| `npm run test:module -- tests/showroom.test.mjs '^M9 '` | 4 项。原模型、预览动作、工作中断、减少动态效果 |
| `npm run test:module -- tests/showroom.test.mjs '^M10 '` | 5 项。四向工位、扩建、换座和回退路径 |
| `npm run test:module -- tests/office-interior.test.mjs '^M9 '` | 4 项。室内家具改动、入座、会议中断和活动路线 |
| `npm run test:module -- tests/interface.test.mjs '^create a blank company\|^3D ray picks\|^idle behaviour'` | 3 项。招聘与切换、场景拾取、真实派工中断 |
| `npm run test:module -- tests/shell-layers.test.mjs '^表单\|^界面提交'` | 4 项。事务、过期编辑和历史记录 |
| `npm run test:module -- tests/office-production.test.mjs '^正式'` | 2 项。界面文案与打包边界 |

## 范围与回退

第一阶段采用组合部件与有限比例。未穷举所有搭配、显卡、触屏设备、极限人数和长时运行，未运行全量回归。无 WebGL 2 时头像保留可编辑选项，办公室简化人物只表达部分细节。镜头、预览动作与撤销记录只在弹窗中有效。

选择原预设并保存即可移除该员工的自定义值。回退实现前先导出公司存档，再还原这次改动并运行 `npm run build`。旧版继续读取 look，旧版编辑员工可能丢弃外观字段，需保留升级版导出的备份。
