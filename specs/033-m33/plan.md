# M33 多模型路由 · 技术设计

## 职责与边界

员工按公开别名选择后续请求的模型，页面可比较同一组 Token 的价格并核对目的地。切换只修改员工偏好，不重发历史材料，不接管暂停中的订单。
[生成策略](../../backend/src/application/generation-policy.ts)负责授权和工具选择。[组装入口](../../backend/src/generation.ts)注入模型路由与传输，旧入口仍导出相同的生成函数。

## 入口与依赖

[ModelsPanel.tsx](../../frontend/modules/employees/views/ModelsPanel.tsx) 读取员工配置和最近回执。M30 模型验收与 M29 后台团队均通过 [gateway.ts](../../backend/src/http/gateway.ts) 选择已配置模型，服务端负责实际连接与密钥使用。

## 数据与接口

[models.ts](../../shared/domain/employees/models.ts) 的 ModelRoute 仅含别名、模型、目的站和单价。quote 按输入输出分别计价，economical 排除未知报价和指定的失败别名。[model-routes.ts](../../backend/src/providers/model-routes.ts) 使用 readRoutes 解析服务配置，routeFor 查找精确路由，publicRoutes 移除路径与凭据。

实现分层见[generation.ts](../../backend/src/application/generation.ts)、[settings.ts](../../backend/src/providers/settings.ts)、[chat-completions.ts](../../backend/src/providers/chat-completions.ts)。

## 关键流程与设计取舍

approvalKey 绑定公司、人员、原配置、目标路由和回执状态，switchModel 二次核对。新路由未指定密钥时不继承默认凭据，同一服务下的多个模型可共享密钥，跨站误配相同凭据须在启动时阻止。

## 异常与验证

仅本地员工、忙碌成员、已失效授权和不可用别名均不能直接切换。[m33.test.mjs](../../tests/m33.test.mjs) 用两套回环 HTTP 服务核对密钥隔离、报价、故障切换、后台分工和变更后队列失效。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 模型适配器迁移

[应用层](../../backend/src/application/model-provider.ts)声明 ModelProvider，持有旧直连入口的互斥状态。模型别名与授权仍由原生成用例准备。供应商传输负责请求格式、工具白名单与用量解析，[响应读取](../../backend/src/providers/response.ts)在 90 秒期限内复用[字节与结构限制](../../shared/contracts/bytes.ts)。[HTTP 请求体](../../backend/src/http/body.ts)复用同一字节读取方法，保留原始字节。模型不可用、返回内容无效或结果不明时不自动改用其他服务。

[适配器契约测试](../../tests/model-provider.test.mjs)在进程内替换供应商与传输，覆盖互斥、异常、终止、拒绝未知工具、响应结构及目标隔离。[网关](../../tests/gateway.test.mjs)和[资源用例](../../tests/service-resources.test.mjs)核对原调用与清理语义。[独立运行测试](../../tests/split.test.mjs)只使用后端 ESM 与运行依赖。进程内验证不能代替真实端口。见[验收记录](../../docs/acceptance/backend-typescript.md)。
