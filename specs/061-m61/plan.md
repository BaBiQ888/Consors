# M61 订阅与计费 · 技术设计

## 职责与边界

按组织记录 M60 首次成功交付，区分自然月统计和订阅周期用量。未激活期间仍可计数，无需补扣。离线试算与 M24 游戏余额相互独立。

## 入口与依赖

[BillingPanel.tsx](../../frontend/modules/organization/views/BillingPanel.tsx) 调用 M59 组织账单，仅所有者或财务可用。[enterprise.ts](../../backend/src/modules/organization/application/enterprise.ts) 向计费服务注入会话复核函数，并在交付回调中登记用量。

## 数据与接口

[openBillingService](../../backend/src/modules/organization/billing.ts) 在站点 SQLite 保存账户、用量、发票和事件。同步的 `record` 复用交付事务，以组织和任务为联合主键。浏览器通过 `request` 取回 `BillingStatement`，用 [billCsv](../../frontend/modules/organization/application/billing.ts) 输出最近 24 个有记录的 UTC 月份，金额用美分结算。

实现分层见[billing.ts](../../backend/src/modules/organization/application/billing.ts)、[payment-events.ts](../../backend/src/modules/organization/application/payment-events.ts)、[stripe.ts](../../backend/src/modules/organization/adapters/stripe.ts)、[ledger-store.ts](../../backend/src/modules/organization/persistence/ledger-store.ts)。

## 关键流程与设计取舍

结账前核对用户确认、账单修订号、商品价格与计量器。支付回跳不改变订阅，`webhook` 对原始字节验签并检查时间，再读取当前订阅核对订单归属。重复事件和发票各自去重。手动上报超额量时以批次摘要锁定范围。

## 异常与验证

超时重试沿用订单和幂等键，陈旧用量待人工核对。[m61.test.mjs](../../tests/m61.test.mjs) 以假密钥和受控响应验证改动原文、乱序回调、跨月汇总和角色撤回。真实支付仍需测试商户验证。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [组织授权、调度和计费](../../docs/architecture/organization.md) · [organization-layers.test.mjs](../../tests/organization-layers.test.mjs)

## 0.74.0 执行与资源约束

待上报用量走专用索引，保留原有幂等键和账期过滤。支付响应按有效字节限额读取，未知状态留待核对。

[实现](../../backend/src/modules/organization/persistence/ledger-store.ts) · [设计与恢复](../../docs/architecture/storage-performance.md) · [storage-performance.test.mjs](../../tests/storage-performance.test.mjs)

M79.5 补充[双库运行与迁移](../079-m79.5/plan.md)和[数据库适配](../../docs/architecture/organization-postgres.md)。默认仍使用 SQLite，PostgreSQL 的版本、查询与复验范围见对应设计。

## 已付款通知迟到

[回调](../../backend/src/modules/organization/application/payment-events.ts)对已取消且仍绑定原订阅的已付发票核对客户、随附订单和渠道配置，查询提供方后在写事务内复查账户版本和归属。跳过订阅状态变更，沿用事件号去重及发票金额、时间核验。已换订阅的历史账单仍需人工核对。[回归](../../tests/m61.test.mjs)覆盖重复回调、冲突、跨组织隔离和查询期间重新结账。

## 公司助手工具边界

订阅套餐按单位试算，模型用量按已配置路由的词元数和单价估计。两者不混用。未填模型单价时不得将费用视为零。[线上验证范围](../../docs/acceptance/M110-online.md)

企业账号的摘要和匿名导出由组织编号确定。示例费用试算只用单位数，在本机完成。按免费层要求验收时只核对隔离账号及本地试算，需要用量时在隔离站点实际完成一项任务，不接入支付、外部用量上报或订阅管理服务。
