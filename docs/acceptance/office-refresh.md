# 独立前端更新与刷新验收

2026-12-20，在 macOS arm64、Node.js 24.10.0 上复验。目标是让网页内容更新后继续使用原端口，避免重启正在提供服务的进程。

## 实机检查

1. 使用新版独立网页服务加载 0.100.0 页面，确认首页与 API 均可用。记录两个进程和端口。
2. 在 0.100.1 源码目录执行 `npm run build:frontend`。再次请求同一首页，确认版本为 0.100.1，响应与新构建注入当前会话后的内容一致。
3. 两个进程和端口保持不变。首页、API 和模型连接列表均返回 HTTP 200，页面包含员工聊天和头顶菜单。只读取连接列表，未调用外部模型。

## 按模块复验

逐条执行，每条结束后再运行下一条。

| 命令 | 通过数 | 覆盖范围 |
| --- | ---: | --- |
| `make test FILE=tests/split.test.mjs` | 4 | 独立包启动、构建中途刷新、同大小文件替换、恢复旧版、API 凭据轮换 |
| `make test FILE=tests/service-resources.test.mjs PATTERN='页面代理'` | 1 | 上游会话大小与断开连接处理 |
| `make test FILE=tests/head-actions.test.mjs` | 5 | 员工悬停、轻触、键盘和操作归属 |
| `make test FILE=tests/office-chat.test.mjs` | 5 | 本机问候、上下文隔离、防重、取消与预算 |
| `make test FILE=tests/project-conventions.test.mjs` | 5 | 维护入口、分包、文档链接与版本一致性 |

本次使用 HTTP 实测、隔离进程和界面自动化用例。未做全量回归、人工浏览器验收或付费模型调用。已打开的标签页不自动更新。服务端代码和单进程部署仍需单独重启。

## 回退

仅回退网页时，将原先完整的 `Consors.html` 放回原位后刷新。若还要回退独立网页服务程序，恢复对应版本的前端运行包并在原地址重启前端。无需迁移数据库或重新发送员工消息。

[设计说明](../architecture/runtime-client.md) · [更新方式](../development/workflow.md)
