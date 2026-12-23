# M37 应用交付 · 技术设计

## 职责与边界

让用户将报告导出为邮件草稿、全天日程，或明确授权读取预设仓库、发送纯文本群消息。草稿不连接邮箱，群机器人地址和密钥由本机服务掌管。

## 入口与依赖

[IntegrationsPanel.tsx](../../frontend/modules/tools/views/IntegrationsPanel.tsx) 接收 M36 调研交付及 M18 办公稿。用户选中的议题可送往 M13 或 M18。在线请求通过 [gateway.ts](../../backend/src/http/gateway.ts) 的 `/api/apps`，独立同步站不开放。

## 数据与接口

[integrations.ts](../../frontend/modules/tools/application/integrations.ts) 定义 `Draft`、`Issue` 和 `Preview`。`mailDraft` 编码主题和正文，`calendarDraft` 按 UTF-8 字节折行。服务端 [delivery.ts](../../backend/src/modules/tools/delivery.ts) 的 `handleApps` 按 `preview`、`run` 两阶段处理请求。

实现分层见[connectors.ts](../../frontend/infrastructure/transport/connectors.ts)。

## 关键流程与设计取舍

预览凭证绑定浏览器身份、公司、目标配置和消息，两分钟内可用一次。议题只返回编号和标题。发送前 `reserve` 在 SQLite 写入摘要及未知状态，拦截并发和重发。平台明确拒绝才释放占位，飞书两种状态字段相互矛盾时保留未知状态，避免重复投递。

## 异常与验证

不向页面传递机器人原始错误。[m37.test.mjs](../../tests/m37.test.mjs) 检查文件编码、授权失效、受控回执与去重。真实仓库权限、收件应用导入和群接收仍需独立联调。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 执行请求与一次性确认

[应用入口](../../backend/src/modules/tools/delivery.ts)在收到执行动作时即取走一次性确认，再校验内容、目标和中止信号。仅凭据、目标、公司及正文等与预览一致且已明确确认时才允许调用。投递去重仍独立生效。[回归](../../tests/m37.test.mjs)覆盖无效正文、取消与原请求重放。
