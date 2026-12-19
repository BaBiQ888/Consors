# 后端

[TypeScript 开发与迁移](../docs/development/backend-typescript.md) · [全局规范](../agent.md#后端架构与-typescript)。同名 .ts 是源码，.mjs 是供 Node 直接加载的生成文件。修改后在仓库根执行 npm run build:types，再运行 npm run check:backend。其他旧模块见[待迁移清单](../scripts/backend-legacy.json)。

[启动入口](start.mjs) 负责运行模式、端口和关闭信号。[bootstrap](bootstrap) 管理持久化资源的创建与逆序关闭，装配本机联测适配器。[http](http) 负责来源、认证、路由、请求体与响应。模型生成和用例分发在 [application](application)，供应商传输在 [providers](providers)。

[infrastructure](infrastructure) 隔离双数据库驱动与有界临时资源。数据库选择和停服迁移见[操作指南](../docs/guides/postgres.md)，线程及事务边界见[设计](../specs/079-m79.5/plan.md)。

| 服务域 | 职责 |
| --- | --- |
| [runtime](modules/runtime) | 版本化命令、会话执行权、单次动作登记、回执匹配和重启判定 |
| [employees](modules/employees) | M68–M72 会话与决策、单次工具授权、员工消息和重启恢复 |
| [workforce](modules/workforce) | 值班任务、团队、日程和共用费用账本。排期与团队共用值班库连接 |
| [organization](modules/organization) | 站点会话、同步、租户权限、调度、用量和订阅 |
| [tools](modules/tools) | 工具调用、桌面、浏览器、代码执行及工作区的受限适配 |

在仓库或后端运行包根目录用 `make backend` 或 `node backend/start.mjs --api-only` 启动 API。源码也可在本目录执行 npm run build 与 npm start，运行时工作目录固定在仓库根。独立服务读取 CONSORS_API_PORT，默认 4398，仅监听 127.0.0.1。没有 Web 页面时根地址返回本机页面会话，包含短期令牌，禁止对外代理或记录。公网同步站保留独立入口及不同授权边界。由共享代码打包的执行模块位于 [generated](generated)，改源文件后重建，不能直接编辑生成代码。
