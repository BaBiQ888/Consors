# 后端 TypeScript 开发与迁移

[全局规范](../../agent.md#后端架构与-typescript) · [后端入口](../../backend/README.md) · [验证记录](../acceptance/backend-typescript.md)

## 第一次修改

从仓库根目录按锁文件安装依赖。启动方式和端口保持不变。开发时修改 .ts 后先构建，再运行受影响模块。独立运行包使用已编译的 ESM 文件，无需运行 TypeScript 编译器。

```sh
npm ci
npm run build
npm run check:backend
npm run impact -- backend/src/modules/runtime/kernel.ts
npm run test:module -- tests/runtime-kernel.test.mjs
```

只改后端时用 `npm run build:backend`。开发 API 可用 `npm run dev:backend`，它监听后端与共享源码，串行执行构建，成功后启动 `backend/dist/start.js --api-only`。完整工作台仍用 `npm run dev`。修改页面或验收包后执行 `npm run build`。提交前执行 `npm run check`。

| 维护位置 | 本地输出 | 用途 |
| --- | --- | --- |
| [后端源文件](../../backend/src) | `backend/dist/**/*.js` | Node 直接运行，保持模块相对位置 |
| [共享契约](../../shared/contracts) | `shared/dist/contracts/*.js` | 供 Node 网页宿主和独立后端使用，浏览器构建直接导入 TypeScript |
| [服务构建](../../scripts/build-server.mjs)和[验收构建](../../scripts/build-verification.mjs) | `backend/dist/generated/*.js` | 共享执行器、文档、工作区与四个验收入口 |
| [执行器类型](../../backend/tsconfig.worker.json) | `backend/dist/types/worker-contracts.d.ts` | 只在类型检查时使用 |

仓库根目录的 `dist/` 留给本地发布包。后端与共享契约的输出目录都由 Git 忽略。旧的 `backend/start.mjs` 入口已移除，直接调用改用 `node backend/dist/start.js`，兼容启动器 `node server/start.mjs` 仍可用。

## 从一个员工命令读起

| 位置 | 职责和不变量 |
| --- | --- |
| [v1 契约](../../shared/contracts/agent-runtime.ts) | 先识别版本与来源，限定 duty 的 action 和 harness 的 op。具体字段和授权留给各业务用例。 |
| [RuntimeController](../../backend/src/modules/runtime/commands.ts) | HTTP 层完成来源与身份验证后，控制器检查命令、启用范围、字节预算与取消。兼容入口和 v1 调用同一个服务。 |
| [员工命令](../../backend/src/modules/employees/application/commands.ts)与[会话命令](../../backend/src/modules/employees/application/session-commands.ts) | 工作单入口校验命令和调用范围，交给对应的员工用例。只读摘要、偏好并发检查和脚本回执分别处理。 |
| [SessionService](../../backend/src/modules/employees/application/sessions.ts) | 以工作空间和员工确定执行位置。默认同时运行 8 人，全局最多等待 256 项，每人最多等待 32 项。取消等待不推进轮次，关闭拒绝排队请求。 |
| [会话领域](../../backend/src/modules/employees/domain/session.ts)和[持久化适配器](../../backend/src/modules/employees/adapters/sessions.ts) | 领域声明容量和最小 Repository，数据库实现读取、原子推进及回执去重。沿用原主键、索引和同一事务，不改表。 |
| [RuntimeKernel](../../backend/src/modules/runtime/kernel.ts) | 只依赖会话端口。轮到员工时复查授权，登记前同步核对版本和预算。回执按工作单与调用匹配，只消费一次，结果不明时待核对。 |
| [服务组装](../../backend/src/bootstrap/wiring.ts) | 将同一会话服务和内核注入值班与员工服务。业务回调可按原方式独立传递。 |

平台提供状态和执行约束，模型依据每轮观察选动作。未改变模型、员工权限、决策策略或工具目录。

## 新建与维护模块

1. 在对应业务域写 .ts，给端口、DTO 和异常明确类型。后端 TypeScript 源码的相对导入使用显式 .ts，纯类型依赖使用 import type。跨入口协议放在 shared/contracts，加入[后端类型配置](../../backend/tsconfig.json)并确认独立运行包携带它。浏览器可直接引用共享源，旧调用方仍可导入生成的 ESM。
2. 后端没有旧模块豁免。构建器核对所有业务源码和生成入口。对外导出变动时保留兼容入口，在业务域的组装文件中注入具体适配器。入口只转发调用，领域层不加载网络或数据库驱动。
3. [构建器](../../scripts/backend-types.mjs)以同一份 TypeScript 程序严格检查并生成 ESM。esbuild 将相对引用映射为 `.js`，Node 按 `type: module` 加载。`check:backend` 在内存重新生成普通模块，已构建过的一组产物若有缺失、漂移及手写覆盖都会报错。未构建的干净检出可先做静态检查。打包检查要求全部产物齐备，并复核独立生成的七个包。架构图按源码建索引，`impact` 支持传入源码或对应产物。
4. 新模块须有正常、拒绝与恢复证据。更新模块 plan.md，执行 npm run specs:sync 与 npm run architecture。按全局规范逐个运行受影响的测试文件。构建或打包调整后执行 npm run check:package。源码包携带类型配置、声明和源码，独立后端包只需要运行文件。
5. 回退时先停服，恢复前一版源码、依赖锁和调用方。在干净目录执行对应版本的安装与构建步骤后重启。本次不改数据库。
6. 两种数据库的增删改查语句和行映射只写一份，由[数据库层](../../backend/src/infrastructure/storage/database.ts)换占位符。新建表时建表语句也只写一份，按方言传入差异部分，参照[工作正文](../../backend/src/modules/employees/adapters/work-payloads.ts)和[入口索引](../../backend/src/modules/employees/adapters/entry-index.ts)。已发布的旧表保留两份建表语句：PostgreSQL 的版本链迁移不能改写，只能追加新版本。业务含义（例如哪些状态算进行中）不要分别写进两份 SQL，先在领域层定义常量再拼进语句；作为索引表达式时，改动前后要核对生成的文本，SQLite 的 `INDEXED BY` 对不上已建索引会直接报错。
7. 跨模块共用的标识（工作空间键、路由指纹）放在[运行时标识](../../backend/src/modules/runtime/bindings.ts)，前后端共用的上限和判断放在 shared/contracts，不要在各模块各写一份算法。

## 模型适配器

[应用接口和直连服务](../../backend/src/application/model-provider.ts)只约定调用目标、模型输入、正文、用量和已筛选的错误。直连服务在请求期间独占执行位置，完成或失败都释放。未识别异常只返回通用提示。旧调用方可继续调用 complete。供应商实现可经构造器替换，无需复制授权逻辑。

[服务配置](../../backend/src/providers/settings.ts)读取环境，[模型路由](../../backend/src/providers/model-routes.ts)校验目标、别名和费率。公开信息只保留别名、模型、来源和费率。[传输适配器](../../backend/src/providers/chat-completions.ts)检查供应商响应与获准工具，[响应读取](../../backend/src/providers/response.ts)复用[字节限制](../../shared/contracts/bytes.ts)。外部结果不明时不自动重发。接入新实现时使用合成目标运行[契约用例](../../tests/model-provider.test.mjs)。

## 业务域与装配关系

后端采用 MVC 分层，View 由前端负责。领域模型负责业务约束，Repository 负责读写。控制器处理协议和命令，Service 负责用例、事务及生命周期。类用来保护状态，校验及映射保留纯函数。

| 范围 | 设计与代码 |
| --- | --- |
| HTTP 与开放接口 | [GatewayController](../../backend/src/http/handler.ts) 按[路由策略](../../backend/src/http/routes.ts)核验身份和大小。机器调用由[开放工作命令](../../backend/src/application/open-work.ts)限定授权作用域。 |
| 员工 | [运行入口](../../backend/src/modules/employees/runtime.ts) 组装[调度器](../../backend/src/modules/employees/application/scheduler.ts)、[单轮决策](../../backend/src/modules/employees/application/plan-turn.ts)与[仓储](../../backend/src/modules/employees/repository.ts)。状态、会话回执、正文和索引在同一事务中写入。配置变更后再次核对工具权限。 |
| 值班 | [装配入口](../../backend/src/modules/workforce/index.ts) 注入模型、账本和会话。[控制器](../../backend/src/modules/workforce/application/controller.ts)接收命令，[处理阶段](../../backend/src/modules/workforce/application/phase.ts)先登记调用再发送，未知结果不自动重发。 |
| 组织 | [站点控制器](../../backend/src/modules/organization/controllers/station.ts)分流请求，[任务](../../backend/src/modules/organization/application/job-service.ts)、[协作](../../backend/src/modules/organization/application/collaboration-service.ts)和[订阅](../../backend/src/modules/organization/application/billing.ts)使用独立端口。 |
| 工具 | [审批票据](../../backend/src/modules/tools/preview-tickets.ts)隔离授权，MCP 按绑定消费。[工作区用例](../../backend/src/modules/tools/application/workspace.ts)只依赖仓储。浏览器与代码运行环境分别管理资源。 |
| 基础设施 | [数据库端口](../../backend/src/infrastructure/storage/database.ts)区分 SQLite 和 PostgreSQL。跨线程使用[命令协议](../../backend/src/bootstrap/worker-protocol.ts)，临时缓存、对象、检索和唤醒使用[资源端口](../../backend/src/infrastructure/ports/contract.ts)。 |

## 哪些文件应当提交

编辑并提交源码、配置、测试和文档。手写的[模块声明](../../backend/src/generated)保留在源码目录。运行代码由构建器生成，禁止与源码并排、手改或提交。`build:types` 只更新普通 ESM 与工作线程的临时声明，不能替代首次完整构建。SDK、测试、网页宿主与维护脚本的 `.mjs` 是独立入口。
