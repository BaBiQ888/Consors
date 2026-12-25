# M109 经营分析、质量与异常

## 职责与边界

用户描述要查的项目和人员。助手只依据本机保留的回执、工单与经营记录说明费用和质量。异常建议不触发增额、验收或自动重试。

## 入口与依赖

[经营工具](../../frontend/modules/employees/application/companyFinance.ts)依赖 M19、M76、M93、M94、M107。复用[收支规则](../../shared/domain/organization/finance.ts)、[预算账本](../../shared/application/duty.ts)和[工单摘要](../../frontend/modules/employees/application/companyOrders.ts)。[公司主页](../../frontend/app/views/CompanyHome.tsx)提示等待预算、结果待核对、逾期和返工复核事项。

## 数据与接口

business_report 按项目来源、实际调用人及交付负责人归因，分别列出实际、估算、预留、未知、验收、退回、待审与求助。公司、项目和员工的数字不可相加。finance_entry 使用原账本登记美元收支或冲销，保留凭证。budget_manage 调整公司或项目累计上限，或对指定非团队等待任务申请恢复、停止。

## 关键流程与设计取舍

A193 汇总只传必要的计数、金额和编号，不传交付正文。缺少定价或回执时单列未知。报告的员工、项目明细各最多二十项，可指定对象再查。预算和记账变更展示原对象与新值，需在对话内确认。公司模型自身用尽预算时保留手动预算入口。

## 异常与验证

A194 增额与按单恢复分开确认，服务端再次检查额度。结果不明先核账。[经营专项](../../tests/company-finance.test.mjs)覆盖分类归因和两笔预算等待只恢复一笔，[原账本测试](../../tests/m19.test.mjs)验证日期与金额，[联调](../../tests/company-operations.test.mjs)核对项目报告与验收。回退沿用原账本，不撤销已发生成本。见[验收记录](../../docs/acceptance/M101-M110.md)。
