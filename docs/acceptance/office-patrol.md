# 第一人称巡视和员工电脑

关联 A02、A22、A101、A116。沿用俯视和工位数据，在三维空间中就近查看本人交稿。操作步骤见[办公室指南](../guides/office.md#走到员工身边看交稿)。

## 本机验证范围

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
