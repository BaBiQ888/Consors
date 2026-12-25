# M97 企业应用连接器与办公能力深化

[需求](spec.md) · [操作](../../docs/M97.md) · [验收](../../docs/acceptance/M97-M97.md)

## 职责与边界

员工按任务选择资料和工具，已验收的工作可作为候选材料。用户选择材料后在应用交付中决定目标、预览、修改、取消或逐次确认。平台不替员工创建新会话，不给插件和模型签发外发授权。工具结果作为资料，不能批准下一次调用。测试邮箱、日程和群消息都须经当前用户确认。

## 入口与依赖

- [应用交付面板](../../frontend/modules/tools/views/IntegrationsPanel.tsx)通过[交付用例](../../frontend/modules/tools/application/integrations.ts)复用[桌面文稿编码](../../shared/domain/projects/desktopActions.ts)生成 Word 和 Excel，保留本地 EML 和 ICS。
- [传输](../../frontend/infrastructure/transport/connectors.ts)沿用本机页面的 `/api/apps`。[应用入口](../../backend/src/modules/tools/delivery.ts)按服务端配置解析目标，GitHub 只读，飞书和企业微信发送纯文本。[Microsoft Graph 适配器](../../backend/src/modules/tools/enterprise.ts)隔离邮箱、日程及供应商回执。网络传输可注入。

## 数据与接口

`preview` 与 `run` 均携带客户端、公司、应用和正文。`outlook-event` 另需合法公历日期。拒绝扩展字段、任意账号或地址。单次预览凭证绑定正文、账号、目标、日期及配置，限 256 张，120 秒失效。`run` 另需凭证及显式确认。邮件只允许预设测试收件人，日程写入固定账号的 UTC 全天事件，无邀请。执行只返回受理状态和短记录号，GitHub 只回传最多 20 条编号和标题。

## 关键流程与设计取舍

[交付服务](../../backend/src/modules/tools/application/delivery.ts)先通过 [SQLite 仓储](../../backend/src/modules/tools/delivery-store.ts)原子占位再调用适配器。沿用 `apps.sqlite` 的 `deliveries` 去重表，摘要为主键，状态和时间为附属字段。[M108 公司助手](../108-m108/plan.md)新增 `delivery_scope`，只给新记录关联客户端和公司分区，可通过 receipts 查询最近 20 条回执。群消息保留原有摘要。邮箱摘要包含客户端、公司、动作、目标、日期和内容，轮换令牌不改变去重键。去重按主键访问，等待网络前关闭连接，回执按未知状态条件写入。记录不自动淘汰，避免核账前再次发送。

单次调用独享回执函数，首次结果后释放取消监听，重复、冲突或迟到回调均不生效。请求限时 15 秒，结束时清理时钟。GitHub 响应上限 2 MiB，群消息和日程回执上限 64 KiB。邮件只认空正文的 202 受理，日历只认携带有效事件编号且未出现事务冲突的 201。确认送达需另查邮箱。外发状态未知时阻止重试，明确拒绝才释放占位供重新审批。无公开回调端点。

## 异常与验证

- A165 [受控连接器与面板](../../tests/m97.test.mjs)检查目标限制、撤权、跨公司、修改后重新审批、闰日及收件人注入。
- A166 同文件检查重复及迟到回执、并发、重开数据库、取消、凭据轮换和未知阻断。停用时移除 Graph 配置并重启。旧程序仍可使用原表，回退时保留数据库。
- A167 同文件检查只读议题、群消息去重、可编辑文稿读回及公式文本化。[原有交付回归](../../tests/m37.test.mjs)单独执行。实际账号、真实收发、Office 原生可编辑性和排版仍需隔离实机验证。

## 本机复验

复用 M58 原文导出和 M18 导入路径，核对转义串、小数及原生 Office 编辑。外部仓库和群聊权限边界不变。 [验证记录](../../docs/acceptance/local-follow-up.md)

## 无效目标与重放

Microsoft 365 沿用[应用入口](../../backend/src/modules/tools/delivery.ts)的单次确认。执行时即使目标配置无效也消耗确认，修正后须重新预览。[回归](../../tests/m97.test.mjs)覆盖邮箱、凭据、日期改变后恢复原值，确认失败不发请求。
