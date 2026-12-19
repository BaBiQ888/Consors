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

只改后端 TypeScript 时，build:types 足够。改到共享执行模块或页面时，执行 npm run build。提交前执行 npm run check。检查类型与产物不会改写文件。旧入口仍可传给 impact，报告会定位到 .ts 源码。

## 从一个员工命令读起

| 位置 | 职责和不变量 |
| --- | --- |
| [v1 契约](../../shared/contracts/agent-runtime.ts) | 先识别版本与来源，限定 duty 的 action 和 harness 的 op。具体字段和授权留给各业务用例。 |
| [RuntimeController](../../backend/modules/runtime/commands.ts) | HTTP 层完成来源与身份验证后，控制器检查命令、启用范围、字节预算与取消。兼容入口和 v1 调用同一个服务。 |
| [员工命令](../../backend/modules/employees/application/commands.mjs)与[会话命令](../../backend/modules/employees/application/session-commands.ts) | 旧工作单入口只把会话读写交给已迁移用例。只读摘要、偏好并发检查和脚本回执分别处理。 |
| [SessionService](../../backend/modules/employees/application/sessions.ts) | 以工作空间和员工确定执行位置。默认同时运行 8 人，全局最多等待 256 项，每人最多等待 32 项。取消等待不推进轮次，关闭拒绝排队请求。 |
| [会话领域](../../backend/modules/employees/domain/session.ts)和[持久化适配器](../../backend/modules/employees/adapters/sessions.ts) | 领域声明容量和最小 Repository，数据库实现读取、原子推进及回执去重。沿用原主键、索引和同一事务，不改表。 |
| [RuntimeKernel](../../backend/modules/runtime/kernel.ts) | 只依赖会话端口。轮到员工时复查授权，登记前同步核对版本和预算。回执按工作单与调用匹配，只消费一次，结果不明时待核对。 |
| [服务组装](../../backend/bootstrap/wiring.mjs) | 将同一会话服务和内核注入值班与员工服务。业务回调可按原方式独立传递。 |

平台提供状态和执行约束，模型依据每轮观察选动作。未改变模型、员工权限、决策策略或工具目录。

## 新建或迁移文件

1. 在对应业务域写 .ts，给端口、DTO 和异常明确类型。后端 TypeScript 源码的相对导入使用显式 .ts，纯类型依赖使用 import type。跨入口协议放在 shared/contracts，加入[后端类型配置](../../backend/tsconfig.json)并确认独立运行包携带它。浏览器可直接引用共享源，旧调用方仍可导入生成的 ESM。
2. 迁移前先检查未提交改动。将旧手写文件从[旧模块清单](../../scripts/backend-legacy.json)移出，完成源文件转移后移除已迁移的旧副本，构建器会拒绝覆盖未标识的手写代码。旧调用者继续导入同一路径的 .mjs。清单只减不增，脚本和独立 SDK 不在后端清单内。
3. [构建器](../../scripts/backend-types.mjs)使用 TypeScript 严格检查，esbuild 将相对引用映射为 .mjs。同名文件带生成标记，和源码一起提交。检查器在内存中重新构建并逐项比较，缺失、漂移和手写覆盖都报错。架构图以 .ts 为准，影响分析保留类型依赖，运行环检测只跟随执行依赖。
4. 新模块须有正常、拒绝与恢复证据。更新模块 plan.md，执行 npm run specs:sync 与 npm run architecture。按全局规范逐个运行受影响的测试文件。构建或打包调整后执行 npm run check:package。源码包携带类型配置、清单和源码，独立后端包只需要运行文件。
5. 以同一提交中的 .ts、生成的 .mjs、旧模块清单、依赖和调用点为回退单元。停服后恢复此前提交的整套文件再启动。当前批次无需迁移数据库，禁止只恢复一份生成文件。若后续另有数据迁移，按对应模块的恢复说明执行。

## 模型适配器

[应用接口和直连服务](../../backend/application/model-provider.ts)只约定调用目标、模型输入、正文、用量和已筛选的错误。直连服务在请求期间独占执行位置，完成或失败都释放。未识别异常只返回通用提示。旧调用方可继续调用 complete。供应商实现可经构造器替换，无需复制授权逻辑。

[服务配置](../../backend/providers/settings.ts)读取环境，[模型路由](../../backend/providers/model-routes.ts)校验目标、别名和费率。公开信息只保留别名、模型、来源和费率。[传输适配器](../../backend/providers/chat-completions.ts)检查供应商响应与获准工具，[响应读取](../../backend/providers/response.ts)复用[字节限制](../../shared/contracts/bytes.ts)。外部结果不明时不自动重发。接入新实现时使用合成目标运行[契约用例](../../tests/model-provider.test.mjs)。

## 迁移范围

当前覆盖统一运行时、员工会话服务、会话相关命令、数据库适配器、共用校验、模型供应商和字节流读取。原工作单调度、值班、组织、工具等仍有旧实现。严格检查范围以 backend/tsconfig.json 为准，不能据此宣称全部旧业务已经类型化。后续按工作单执行、工具与组织等业务边界分批迁移，优先覆盖真实调用链和可恢复失败。
