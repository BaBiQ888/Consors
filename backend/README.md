# 后端

[TypeScript 开发与迁移](../docs/development/backend-typescript.md) · [全局规范](../agent.md#后端架构与-typescript)。编辑 [src](src) 下的 TypeScript。构建沿用源码目录结构，将 Node ESM 输出到 `dist/`。两者分开存放，只提交源码。

在仓库根目录首次执行 `npm ci` 和 `npm run build`。后续修改后端时使用 `npm run dev:backend` 监听改动，或用 `npm run build:backend` 构建一次、`npm run start:backend` 启动 API。

[启动入口](src/start.ts) 负责运行模式、端口和关闭信号。[bootstrap](src/bootstrap) 管理持久化资源的创建与逆序关闭，装配本机联测适配器。[http](src/http) 负责来源、认证、路由、请求体与响应。模型生成和用例分发在 [application](src/application)，供应商传输在 [providers](src/providers)。

[infrastructure](src/infrastructure) 隔离双数据库驱动与有界临时资源。数据库选择和停服迁移见[操作指南](../docs/guides/postgres.md)，线程及事务边界见[设计](../specs/079-m79.5/plan.md)。

| 服务域 | 职责 |
| --- | --- |
| [runtime](src/modules/runtime) | 版本化命令、会话执行权、单次动作登记、回执匹配和重启判定 |
| [employees](src/modules/employees) | 员工会话与决策、工具授权、协作邀请、记忆、交付、唤醒与重启恢复 |
| [workforce](src/modules/workforce) | 值班任务、团队、日程和共用费用账本。排期与团队共用值班库连接 |
| [organization](src/modules/organization) | 站点会话、同步、租户权限、调度、用量和订阅 |
| [tools](src/modules/tools) | 工具调用、桌面、浏览器、代码执行及工作区的受限适配 |

在仓库或后端运行包根目录用 `make backend` 或 `node backend/dist/start.js --api-only` 启动 API。源码也可在本目录执行 npm run build 与 npm start，运行时工作目录固定在仓库根。独立服务读取 CONSORS_API_PORT，默认 4398，仅监听 127.0.0.1。没有 Web 页面时根地址返回本机页面会话，包含短期令牌，禁止对外代理或记录。公网同步站保留独立入口及不同授权边界。共享执行器、文档和工作区由 [构建脚本](../scripts/build-server.mjs) 打包至 `dist/generated/`。改动后需要重新构建。
