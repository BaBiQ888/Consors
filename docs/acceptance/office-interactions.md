# 办公室交互与工作台复验

2026-12-20 · 0.98.0 · Node.js 24.10.0 · [设计](../../specs/088-m88/plan.md) · [操作](../guides/start.md)

在仓库根目录执行 `make build`，再逐一执行 `make test FILE=tests/文件名.test.mjs`，文件并发为 1。下表按测试文件去重，共 51 项通过。本次未做全量回归。

| 文件名 | 通过 | 检查点 |
| --- | ---: | --- |
| [office-interaction](../../tests/office-interaction.test.mjs) | 5 | 画布三维坐标与姓名牌、取消和冲突保护、选择同事、文件校验和迟到读取、工作台目录与头像 |
| [entry-private](../../tests/entry-private.test.mjs) | 4 | 侧栏确认、资料默认不附带、同事范围、同一私聊来源、按人查询、项目采用 |
| [workspace](../../tests/workspace.test.mjs) | 5 | 示例隔离、模块切换、周期任务保存与收取回执 |
| [entry-consent](../../tests/entry-consent.test.mjs) | 7 | 授权范围、回执核对、员工和模型变更 |
| [entry-mode](../../tests/entry-mode.test.mjs) | 4 | 自主执行及兼容入口 |
| [entry-feedback-ui](../../tests/entry-feedback-ui.test.mjs) | 4 | 原入口补证 |
| [work-status-desk](../../tests/work-status-desk.test.mjs) | 7 | 状态分页、员工筛选与跳转 |
| [shell-layers](../../tests/shell-layers.test.mjs) | 8 | 公司隔离、导航和未保存修改保护 |
| [rooms](../../tests/rooms.test.mjs) | 7 | 房间和场景行为 |

工作台首次回归有一项仍假设打开即展示周期任务。更新用例，进入「自主经营」再创建和同步，保留原有计量和去重断言，复验通过。页面使用打包的单文件和 JSDOM，私聊测试使用内存 SQLite 和受控模型。没有发送真实模型请求，也未验证第三方扣费。

## 仍需实机复验

- 桌面浏览器实际拖放 TXT 文件到人物、使用触屏拖动与横竖屏切换。自动化已覆盖坐标命中和事件路径，未验证真实指针手感、窄屏排版或渲染效果。
- 已有办公室的浏览器存档属于原地址。更新时在原端口重启前端并刷新。另起预览端口时浏览器存档和客户端身份独立，不能据此判断原数据丢失。

## 回退

先保存正在编辑的内容，核对未决工作单，避免重发。将前端及单文件一起恢复到 0.97.0 并用原端口重启网页服务。沿用已有服务、数据库和工作来源，已授权的工作仍可从私聊和员工后台查看。内存草稿不会跨页面刷新保留。
