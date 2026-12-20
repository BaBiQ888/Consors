# M33 连接配置和跨协议验证

2026-12-20 · 0.97.0 · Node.js 23.8.0 · [技术设计](../../specs/033-m33/plan.md) · [配置说明](../M33.md)

本机验证使用合成密钥、临时目录、回环 HTTP 和 SQLite。测试在表单中选择 Messages，填入含私有前缀的 Base URL、模型名和价格。保存产生零次模型调用。旧令牌请求返回 403，刷新后下发一张员工工作单，上游收到一次请求，账本登记一次及 17 微美元估算。重读文件可恢复别名，读取接口未回显密钥或私有路径。

## 复验范围

每次只执行一个文件，入口为 `make test FILE=tests/文件名.test.mjs`，并发为 1。下面按调用关系归组。

| 验证范围 | 测试文件名，省略 `.test.mjs` | 通过 |
| --- | --- | ---: |
| 新增连接、协议编解码、生成和传输 | `model-connections`、`model-protocols`、`model-provider`、`model` | 22 |
| 模型验收、路由和故障切换 | `m30`、`m33` | 16 |
| 员工工具、决策、周期授权与预算 | `decision-adapter`、`m71`、`entry-schedule`、`duty` | 31 |
| 评测和缓存限制 | `evaluation-service`、`route-evaluation` | 9 |
| 同源 API、页面传输与拆分运行包 | `gateway`、`gateway-layers`、`transport-layers`、`split` | 26 |
| 模块边界、设计索引、后端编译与打包输入 | `architecture`、`specs`、`backend-types`、`release-inputs` | 11 |

共 20 个文件，115 项通过，0 项跳过。`make build`、`npm run specs:sync`、`npm run architecture`、`make check`、`npm run design:index` 和 `make check-package` 通过。

在独立 SQLite 验收目录重启前后端后，以 `tests/browser-fixture.mjs` 加载实际页面，进入「工作台 → 模型中心」。前端代理返回连接清单，五个协议均可选，Ollama 本机地址预览为 `http://127.0.0.1:11434/api/chat`。未保存修改。经前端代理和独立 API 复读，原有四张工作单、三个员工会话的标识和成果一致。这次检查使用 DOM 模拟环境，未做真实浏览器的视觉比对。

## 边界和回退

没有调用真实供应商、发送真实公司材料、验证实际扣费或运行全量回归。不同模型的工具能力、限流和计费细则需按所选服务核对。未实测 PostgreSQL 进程和 SDK 应用重启后的连接启用，也未验证多进程同时修改同一个配置文件。仅支持同一工作目录运行一套本机服务。

要停用页面配置，先结束在途任务、保留本机私有配置，在服务端设置 `CONSORS_MODEL_SETUP=off` 后重启并刷新。旧环境配置继续可用。回退至旧版时恢复兼容 Chat Completions 的环境配置并去掉新增协议字段，重新构建前后端，核对别名和旧工作授权。无数据库迁移。
