# M24 订阅与市场 · 技术设计

## 职责与边界

在当前公司内试算套餐、记录模拟订单并交付员工或技能。商店金额不进入经营收支，不发起支付，也不改变模型调用预算。

## 入口与依赖

[MarketplacePanel.tsx](../../frontend/modules/organization/views/MarketplacePanel.tsx) 提供套餐、员工、技能和账单页。录用调用 M17 的 [hire](../../shared/domain/office/talent.ts)，技能走 M14 的 [install](../../shared/domain/tools/skills.ts)，请求用量取自 M19 的 [report](../../shared/domain/organization/finance.ts)。

## 数据与接口

[marketplace.ts](../../shared/domain/organization/marketplace.ts) 在 Company.m24 中保存 M24Data，事件含编号、时间、商品、金额和员工编号。金额单位为百万分之一美元。quote 生成 Quote，checkout 复核并提交，statement 重算 Bill，billCsv 导出明细。

## 关键流程与设计取舍

按北京时间自然月重放事件。升级即时补差，降级只改下月续订。模拟合计包括月费、请求超额费与商店订单。已核账、估算和未知模型费分列。员工入职或技能安装成功后才追加订单，同公司复用同一模板免收第二次费用，安装后仍需授权。

## 异常与验证

跨公司、跨月、时钟倒退、报价过期和工位不足均须阻断提交。[m24.test.mjs](../../tests/m24.test.mjs) 核对跨月计价、卸载重装、模拟扩建、账本隔离和 CSV 内容。
