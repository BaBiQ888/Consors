# M24 员工与技能 · 技术设计

## 职责与边界

为当前公司录用员工或安装技能。模型权限、使用预算和经营收支各自独立。0.100.2 移除订阅试算、模拟下单和账单导出。

## 入口与依赖

[MarketplacePanel.tsx](../../frontend/modules/organization/views/MarketplacePanel.tsx) 提供员工、技能和使用记录。录用调用 M17 的 [hire](../../shared/domain/office/talent.ts)，技能走 M14 的 [install](../../shared/domain/tools/skills.ts)。

## 数据与接口

[marketplace.ts](../../shared/domain/organization/marketplace.ts) 从人员和技能清单读取使用情况。`validM24` 仅校验旧版 `Company.m24` 事件的引用、时间、顺序和金额，保留存档原值。新操作不创建订单或更改历史费用，不查询模型回执。

## 关键流程与设计取舍

`reviewTemplate` 绑定原公司和选择项，提交时复核可用性。没有空位时先征得扩建同意，录用成功后才保留扩建结果。安装或重装技能均不授予员工权限。核对使用记录时保留已离职人员的归属。

## 异常与验证

拒绝跨公司、重复确认、错误工位和异常旧记录。[m24.test.mjs](../../tests/m24.test.mjs) 核对入职、扩建、重装、旧存档、账本隔离和界面。见[分模块复验](../../docs/acceptance/real-office.md)。
