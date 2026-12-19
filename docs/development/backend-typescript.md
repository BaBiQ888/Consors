# 后端 TypeScript 开发与迁移

[全局规范](../../agent.md#后端架构与-typescript) · [后端入口](../../backend/README.md) · [验证记录](../acceptance/backend-typescript.md)

## 第一次修改

从仓库根目录按锁文件安装依赖。启动方式和端口保持不变。开发时修改 .ts 后先构建，再运行受影响模块。独立运行包使用已编译的 ESM 文件，无需运行 TypeScript 编译器。

```sh
npm run build:types
npm run check:backend
npm run impact -- backend/modules/runtime/kernel.ts
npm run test:module -- tests/runtime-kernel.test.mjs
```

只改后端 TypeScript 时，build:types 足够。改到共享执行模块或页面时，执行 npm run build。提交前执行 npm run check。检查命令只会更新 build 目录中的临时类型声明，不改写已跟踪的运行文件。旧入口仍可传给 impact，报告会定位到 .ts 源码。

## 从一个员工命令读起

| 位置 | 职责和不变量 |
| --- | --- |
| [v1 契约](../../shared/contracts/agent-runtime.ts) | 先识别版本与来源，限定 duty 的 action 和 harness 的 op。具体字段和授权留给各业务用例。 |
| [RuntimeController](../../backend/modules/runtime/commands.ts) | HTTP 层完成来源与身份验证后，控制器检查命令、启用范围、字节预算与取消。兼容入口和 v1 调用同一个服务。 |
| [员工命令](../../backend/modules/employees/application/commands.ts)与[会话命令](../../backend/modules/employees/application/session-commands.ts) | 工作单入口校验命令和调用范围，交给对应的员工用例。只读摘要、偏好并发检查和脚本回执分别处理。 |
| [SessionService](../../backend/modules/employees/application/sessions.ts) | 以工作空间和员工确定执行位置。默认同时运行 8 人，全局最多等待 256 项，每人最多等待 32 项。取消等待不推进轮次，关闭拒绝排队请求。 |
| [会话领域](../../backend/modules/employees/domain/session.ts)和[持久化适配器](../../backend/modules/employees/adapters/sessions.ts) | 领域声明容量和最小 Repository，数据库实现读取、原子推进及回执去重。沿用原主键、索引和同一事务，不改表。 |
| [RuntimeKernel](../../backend/modules/runtime/kernel.ts) | 只依赖会话端口。轮到员工时复查授权，登记前同步核对版本和预算。回执按工作单与调用匹配，只消费一次，结果不明时待核对。 |
| [服务组装](../../backend/bootstrap/wiring.ts) | 将同一会话服务和内核注入值班与员工服务。业务回调可按原方式独立传递。 |

平台提供状态和执行约束，模型依据每轮观察选动作。未改变模型、员工权限、决策策略或工具目录。

## 新建与维护模块

1. 在对应业务域写 .ts，给端口、DTO 和异常明确类型。后端 TypeScript 源码的相对导入使用显式 .ts，纯类型依赖使用 import type。跨入口协议放在 shared/contracts，加入[后端类型配置](../../backend/tsconfig.json)并确认独立运行包携带它。浏览器可直接引用共享源，旧调用方仍可导入生成的 ESM。
2. 后端没有旧模块豁免。构建器核对所有业务源码和生成入口。对外导出变动时保留兼容入口，在业务域的组装文件中注入具体适配器。入口只转发调用，领域层不加载网络或数据库驱动。
3. [构建器](../../scripts/backend-types.mjs)使用 TypeScript 严格检查，esbuild 将相对引用映射为 .mjs。同名文件带生成标记，和源码一起提交。检查器在内存中重新构建并逐项比较，缺失、漂移和手写覆盖都报错。架构图以 .ts 为准，影响分析保留类型依赖，运行环检测只跟随执行依赖。
4. 新模块须有正常、拒绝与恢复证据。更新模块 plan.md，执行 npm run specs:sync 与 npm run architecture。按全局规范逐个运行受影响的测试文件。构建或打包调整后执行 npm run check:package。源码包携带类型配置、声明和源码，独立后端包只需要运行文件。
5. 以同一提交中的 .ts、生成的 .mjs、依赖和调用点为回退单元。停服后恢复此前提交的整套文件再启动。当前批次无需迁移数据库，禁止只恢复一份生成文件。若后续另有数据迁移，按对应模块的恢复说明执行。

## 模型适配器

[应用接口和直连服务](../../backend/application/model-provider.ts)只约定调用目标、模型输入、正文、用量和已筛选的错误。直连服务在请求期间独占执行位置，完成或失败都释放。未识别异常只返回通用提示。旧调用方可继续调用 complete。供应商实现可经构造器替换，无需复制授权逻辑。

[服务配置](../../backend/providers/settings.ts)读取环境，[模型路由](../../backend/providers/model-routes.ts)校验目标、别名和费率。公开信息只保留别名、模型、来源和费率。[传输适配器](../../backend/providers/chat-completions.ts)检查供应商响应与获准工具，[响应读取](../../backend/providers/response.ts)复用[字节限制](../../shared/contracts/bytes.ts)。外部结果不明时不自动重发。接入新实现时使用合成目标运行[契约用例](../../tests/model-provider.test.mjs)。

## 业务域与装配关系

后端采用 MVC 分层，View 由前端负责。领域模型负责业务约束，Repository 负责读写。控制器处理协议和命令，Service 负责用例、事务及生命周期。类用来保护状态，校验及映射保留纯函数。

| 范围 | 设计与代码 |
| --- | --- |
| HTTP 与开放接口 | [GatewayController](../../backend/http/handler.ts) 按[路由策略](../../backend/http/routes.ts)核验身份和大小。机器调用由[开放工作命令](../../backend/application/open-work.ts)限定授权作用域。 |
| 员工 | [运行入口](../../backend/modules/employees/runtime.ts) 组装[调度器](../../backend/modules/employees/application/scheduler.ts)、[单轮决策](../../backend/modules/employees/application/plan-turn.ts)与[仓储](../../backend/modules/employees/repository.ts)。状态、会话回执、正文和索引在同一事务中写入。配置变更后再次核对工具权限。 |
| 值班 | [装配入口](../../backend/modules/workforce/index.ts) 注入模型、账本和会话。[控制器](../../backend/modules/workforce/application/controller.ts)接收命令，[处理阶段](../../backend/modules/workforce/application/phase.ts)先登记调用再发送，未知结果不自动重发。 |
| 组织 | [站点控制器](../../backend/modules/organization/controllers/station.ts)分流请求，[任务](../../backend/modules/organization/application/job-service.ts)、[协作](../../backend/modules/organization/application/collaboration-service.ts)和[订阅](../../backend/modules/organization/application/billing.ts)使用独立端口。 |
| 工具 | [审批票据](../../backend/modules/tools/preview-tickets.ts)隔离授权，MCP 按绑定消费。[工作区用例](../../backend/modules/tools/application/workspace.ts)只依赖仓储。浏览器与代码运行环境分别管理资源。 |
| 基础设施 | [数据库端口](../../backend/infrastructure/storage/database.ts)区分 SQLite 和 PostgreSQL。跨线程使用[命令协议](../../backend/bootstrap/worker-protocol.ts)，临时缓存、对象、检索和唤醒使用[资源端口](../../backend/infrastructure/ports/contract.ts)。 |

## 如何判断一个文件是否需要修改

backend 下与源文件同名的 .mjs 用于 Node 直接启动、既有测试和独立运行包。修改 .ts，随后构建并一起提交。backend/generated 下的共享执行器、文档、工作区和验收包由独立入口生成，修改共享源码后运行 npm run build。SDK、构建脚本、测试与网页宿主各自独立维护。

[执行器声明配置](../../backend/tsconfig.worker.json)从[共享执行入口](../../shared/application/execution.ts)提取类型到 build 目录，供后端 NodeNext 编译使用。干净检出先运行 npm run build:types 或 npm run check:backend。工作线程、工具和第三方驱动只向调用端暴露必要的端口。运行包无需携带编译器和类型声明。
